"""Uploaded files as formatted documents (richdoc), keeping how they looked: fonts, sizes, colours, bold/italic,
alignment, headings, lists and tables. Scans and photos have no layout to read: the OCR returns Markdown instead.
"""

import io
import re
import unicodedata
from typing import Any
from uuid import uuid4

from docx import Document
from docx.document import Document as DocxDocument
from docx.oxml.ns import qn
from docx.table import Table, _Cell
from docx.text.hyperlink import Hyperlink
from docx.text.paragraph import Paragraph
from docx.text.run import Run

from app.modules.documents.richdoc import Node, from_markdown, normalize

# --- images -------------------------------------------------------------------------------------------------------

IMAGE_TYPES = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}
MAX_IMAGE_BYTES = 10 * 1024 * 1024
EMU_PER_PX = 9525  # Word sizes images in EMUs


class Images:
    """The pictures found while reading a file (logos, stamps, icons): the upload stores them with the contract, and
    the document shows each as "images/<name>"."""

    def __init__(self) -> None:
        self.files: dict[str, tuple[bytes, str]] = {}  # name -> (bytes, content type)

    def add(self, data: bytes, content_type: str) -> str | None:
        if content_type not in IMAGE_TYPES:  # BMP, TIFF…: as PNG; vector formats (EMF, WMF) can't be shown
            try:
                from PIL import Image

                buf = io.BytesIO()
                Image.open(io.BytesIO(data)).save(buf, format="PNG")
                data, content_type = buf.getvalue(), "image/png"
            except Exception:
                return None
        if len(data) > MAX_IMAGE_BYTES:
            return None
        name = f"{uuid4().hex}.{IMAGE_TYPES[content_type]}"
        self.files[name] = (data, content_type)
        return f"images/{name}"


def _image_node(src: str, width: float | None, height: float | None) -> Node:
    attrs: dict[str, Any] = {"src": src}
    if width and height:
        attrs |= {"width": round(width), "height": round(height)}
    return {"type": "image", "attrs": attrs}


# --- DOCX ---------------------------------------------------------------------------------------------------------

ALIGN = {"CENTER": "center", "RIGHT": "right", "JUSTIFY": "justify", "DISTRIBUTE": "justify"}
HIGHLIGHT = {  # Word's highlight colours (WD_COLOR_INDEX)
    "YELLOW": "#ffff00", "BRIGHT_GREEN": "#00ff00", "TURQUOISE": "#00ffff", "PINK": "#ff00ff", "BLUE": "#0000ff",
    "RED": "#ff0000", "DARK_BLUE": "#000080", "TEAL": "#008080", "GREEN": "#008000", "VIOLET": "#800080",
    "DARK_RED": "#800000", "DARK_YELLOW": "#808000", "GRAY_50": "#808080", "GRAY_25": "#c0c0c0", "BLACK": "#000000",
}


def _styles(paragraph: Paragraph) -> list[Any]:
    """The paragraph's style and the styles it is based on, nearest first."""
    chain, style = [], paragraph.style
    while style is not None and len(chain) < 10:
        chain.append(style)
        style = style.base_style
    return chain


def _effective(run: Run, chain: list[Any], get: Any) -> Any:
    """A run's formatting as Word shows it: set on the run, else inherited from the paragraph's styles."""
    for source in [run, run.style, *chain]:
        try:
            value = get(source)
        except (AttributeError, ValueError):
            value = None
        if value is not None:
            return value
    return None


def _run_marks(run: Run, chain: list[Any], link: str | None) -> list[Node]:
    marks: list[Node] = []
    if _effective(run, chain, lambda s: s.font.bold):
        marks.append({"type": "bold"})
    if _effective(run, chain, lambda s: s.font.italic):
        marks.append({"type": "italic"})
    if _effective(run, chain, lambda s: s.font.underline):
        marks.append({"type": "underline"})
    if _effective(run, chain, lambda s: s.font.strike):
        marks.append({"type": "strike"})
    if link:
        marks.append({"type": "link", "attrs": {"href": link}})
    style: dict[str, str] = {}
    rgb = _effective(run, chain, lambda s: s.font.color.rgb if s.font.color and s.font.color.type else None)
    if rgb is not None and str(rgb) != "000000":
        style["color"] = f"#{rgb}"
    if name := _effective(run, chain, lambda s: s.font.name):
        style["fontFamily"] = name
    if size := _effective(run, chain, lambda s: s.font.size):
        style["fontSize"] = f"{size.pt:g}pt"
    highlight = run.font.highlight_color
    if highlight is not None and (css := HIGHLIGHT.get(getattr(highlight, "name", ""))):
        style["backgroundColor"] = css
    if style:
        marks.append({"type": "textStyle", "attrs": style})
    return marks


def _text_nodes(text: str, marks: list[Node]) -> list[Node]:
    nodes: list[Node] = []
    for i, line in enumerate(text.replace("\r", "").split("\n")):
        if i:
            nodes.append({"type": "hardBreak"})
        if line:
            nodes.append({"type": "text", "text": line, **({"marks": marks} if marks else {})})
    return nodes


def _run_images(run: Run, images: Images) -> list[Node]:
    """The pictures drawn in a run (a logo in a letterhead, a stamp), where they sit in the text."""
    nodes = []
    for drawing in run._r.xpath(".//w:drawing"):
        rid = drawing.xpath(".//a:blip/@r:embed")
        extent = drawing.xpath(".//wp:extent")
        part = run.part.related_parts.get(rid[0]) if rid else None
        if part is None or not (src := images.add(part.blob, part.content_type)):
            continue
        cx = int(extent[0].get("cx", 0)) if extent else 0
        cy = int(extent[0].get("cy", 0)) if extent else 0
        nodes.append(_image_node(src, cx / EMU_PER_PX or None, cy / EMU_PER_PX or None))
    return nodes


def _paragraph_inline(paragraph: Paragraph, images: Images) -> list[Node]:
    chain = _styles(paragraph)
    nodes: list[Node] = []
    for item in paragraph.iter_inner_content():
        if isinstance(item, Hyperlink):
            for run in item.runs:
                nodes += _text_nodes(run.text, _run_marks(run, chain, item.url or None))
        else:
            nodes += _run_images(item, images)
            nodes += _text_nodes(item.text, _run_marks(item, chain, None))
    return nodes


def _heading_level(paragraph: Paragraph) -> int | None:
    for style in _styles(paragraph):
        name = (style.name or "").lower()
        if name == "title":
            return 1
        if m := re.fullmatch(r"heading (\d)", name):
            return min(int(m.group(1)), 6)
    return None


def _list_kind(document: DocxDocument, paragraph: Paragraph) -> str | None:
    """"bulletList" or "orderedList" when the paragraph is numbered (Word's numbering), else None."""
    num_pr = paragraph._p.pPr.numPr if paragraph._p.pPr is not None else None
    if num_pr is None:
        for style in _styles(paragraph):
            name = (style.name or "").lower()
            if name.startswith("list bullet"):
                return "bulletList"
            if name.startswith("list number"):
                return "orderedList"
        return None
    if num_pr.numId is None or num_pr.numId.val == 0:
        return None
    try:
        numbering = document.part.numbering_part.element
        num = numbering.num_having_numId(num_pr.numId.val)
        abstract_id = num.abstractNumId.val
        level = num_pr.ilvl.val if num_pr.ilvl is not None else 0
        fmt = numbering.xpath(
            f'./w:abstractNum[@w:abstractNumId="{abstract_id}"]/w:lvl[@w:ilvl="{level}"]/w:numFmt/@w:val')
        return "bulletList" if fmt and fmt[0] == "bullet" else "orderedList"
    except (KeyError, AttributeError, NotImplementedError):
        return "bulletList"


def _paragraph_block(paragraph: Paragraph, images: Images) -> Node:
    attrs: dict[str, Any] = {}
    alignment = paragraph.alignment
    if alignment is None:
        for style in _styles(paragraph):
            if style.paragraph_format.alignment is not None:
                alignment = style.paragraph_format.alignment
                break
    if alignment is not None and (align := ALIGN.get(alignment.name)):
        attrs["textAlign"] = align
    level = _heading_level(paragraph)
    if level:
        attrs["level"] = level
    content = _paragraph_inline(paragraph, images)
    return {"type": "heading" if level else "paragraph", **({"attrs": attrs} if attrs else {}),
            **({"content": content} if content else {})}


def _table_block(document: DocxDocument, table: Table, images: Images) -> Node:
    rows: list[Node] = []
    spans: dict[int, Node] = {}  # grid column -> the cell a vertical merge continues
    for tr in table._tbl.tr_lst:
        header = tr.trPr is not None and tr.trPr.find(qn("w:tblHeader")) is not None
        cells: list[Node] = []
        column = 0
        for tc in tr.tc_lst:
            width = tc.grid_span
            v_merge = tc.vMerge
            if v_merge == "continue" and column in spans:
                cell = spans[column]
                cell.setdefault("attrs", {})["rowspan"] = cell.get("attrs", {}).get("rowspan", 1) + 1
            else:
                content = _blocks(document, _Cell(tc, table), images) or [{"type": "paragraph"}]
                cell = {"type": "tableHeader" if header else "tableCell", "content": content}
                if width > 1:
                    cell["attrs"] = {"colspan": width}
                cells.append(cell)
                if v_merge == "restart":
                    spans[column] = cell
                else:
                    spans.pop(column, None)
            column += width
        if cells:
            rows.append({"type": "tableRow", "content": cells})
    return {"type": "table", "content": rows}


def _blocks(document: DocxDocument, container: Any, images: Images) -> list[Node]:
    """The blocks of a body or a table cell, in order; numbered paragraphs grouped into lists."""
    blocks: list[Node] = []
    for item in container.iter_inner_content():
        if isinstance(item, Table):
            blocks.append(_table_block(document, item, images))
            continue
        block = _paragraph_block(item, images)
        kind = _list_kind(document, item) if block["type"] == "paragraph" else None
        if kind is None:
            blocks.append(block)
            continue
        if not blocks or blocks[-1]["type"] != kind:
            blocks.append({"type": kind, "content": []})
        blocks[-1]["content"].append({"type": "listItem", "content": [block]})
    return blocks


def docx_to_doc(data: bytes, images: Images | None = None) -> Node:
    document = Document(io.BytesIO(data))
    return normalize({"type": "doc", "content": _blocks(document, document, images or Images())})


# --- PDF ----------------------------------------------------------------------------------------------------------

ARABIC = re.compile(r"[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]")
SUBSET = re.compile(r"^[A-Z]{6}\+")
LIST_START = re.compile(r"^(\(?\d{1,3}[.)]|[•●▪◦\-–]|[a-z][.)])\s")


def _css_color(color: Any) -> str | None:
    """A pdf fill colour (grey, RGB or CMYK, 0-1) as #rrggbb; None for black or unknown."""
    if not isinstance(color, (list, tuple)) or not color:
        return None
    try:
        values = [float(c) for c in color]
    except (TypeError, ValueError):
        return None
    if len(values) == 1:
        r = g = b = values[0]
    elif len(values) == 3:
        r, g, b = values
    elif len(values) == 4:
        c, m, y, k = values
        r, g, b = (1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)
    else:
        return None
    hex_color = "#{:02x}{:02x}{:02x}".format(*(max(0, min(255, round(v * 255))) for v in (r, g, b)))
    return None if hex_color == "#000000" else hex_color


def _font(fontname: str) -> tuple[str, bool, bool]:
    """(family, bold, italic) from a PDF font name like "ABCDEF+TimesNewRomanPS-BoldItalicMT"."""
    name = SUBSET.sub("", fontname or "")
    lowered = name.lower()
    bold = any(w in lowered for w in ("bold", "black", "heavy", "semibold"))
    italic = "italic" in lowered or "oblique" in lowered
    family = re.split(r"[-,]", name)[0]
    family = re.sub(r"(PS)?(MT)?$", "", family)
    family = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", family).strip()
    return family, bold, italic


def _word_style(word: dict[str, Any]) -> tuple[Any, ...]:
    family, bold, italic = _font(word.get("fontname", ""))
    return family, round(float(word.get("size", 0)) * 2) / 2, bold, italic, _css_color(word.get("non_stroking_color"))


MIRRORED = str.maketrans("()[]{}<>«»", ")(][}{><»«")
LTR_WORD = re.compile(r"[A-Za-z0-9\u00C0-\u024F]")


def _logical(word: dict[str, Any]) -> dict[str, Any]:
    """A word of an Arabic line as text: PDFs keep Arabic in visual order (its letters left to right as drawn, and
    often in presentation forms) with mirrored brackets, so it is reversed, normalised and un-mirrored."""
    text = word["text"]
    if ARABIC.search(text):
        text = unicodedata.normalize("NFKC", text[::-1]).translate(MIRRORED)
    elif not LTR_WORD.search(text):
        text = text[::-1].translate(MIRRORED)  # punctuation, drawn left to right and mirrored
    return {**word, "text": text}


def _lines(words: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    lines: list[list[dict[str, Any]]] = []
    for word in sorted(words, key=lambda w: (round(w["top"]), w["x0"])):
        if lines and abs(lines[-1][0]["top"] - word["top"]) <= max(2.0, float(word.get("size", 10)) * 0.3):
            lines[-1].append(word)
        else:
            lines.append([word])
    for i, line in enumerate(lines):
        if not ARABIC.search(" ".join(w["text"] for w in line)):
            line.sort(key=lambda w: w["x0"])
            continue
        line.sort(key=lambda w: -w["x1"])  # right to left: the reading order
        line = [_logical(w) for w in line]
        # A run of Latin words or numbers inside it still reads left to right ("Back-End Developer").
        ordered: list[dict[str, Any]] = []
        run: list[dict[str, Any]] = []
        for w in line + [{"text": "", "x0": 0, "x1": 0}]:
            if w["text"] and LTR_WORD.search(w["text"]) and not ARABIC.search(w["text"]):
                run.append(w)
                continue
            ordered += run[::-1]
            run = []
            if w["text"]:
                ordered.append(w)
        lines[i] = ordered
    return lines


def _gap_before(prev: dict[str, Any], word: dict[str, Any]) -> bool:
    """Whether a space separates two words of a line (punctuation drawn tight against a word has none)."""
    gap = (word["x0"] - prev["x1"]) if word["x0"] >= prev["x0"] else (prev["x0"] - word["x1"])
    return gap > float(word.get("size", 10)) * 0.15


def _runs(line: list[dict[str, Any]], body: tuple[str, float]) -> list[Node]:
    """A line's words as text nodes; fonts, sizes and colours that differ from the body text are kept as marks."""
    nodes: list[Node] = []
    for i, word in enumerate(line):
        family, size, bold, italic, color = _word_style(word)
        marks: list[Node] = []
        if bold:
            marks.append({"type": "bold"})
        if italic:
            marks.append({"type": "italic"})
        style: dict[str, str] = {}
        if family and family != body[0]:
            style["fontFamily"] = family
        if size and abs(size - body[1]) >= 0.5:
            style["fontSize"] = f"{size:g}pt"
        if color:
            style["color"] = color
        if style:
            marks.append({"type": "textStyle", "attrs": style})
        text = word["text"] + (" " if i < len(line) - 1 and _gap_before(word, line[i + 1]) else "")
        if nodes and nodes[-1].get("marks", []) == marks:
            nodes[-1]["text"] += text
        else:
            nodes.append({"type": "text", "text": text, **({"marks": marks} if marks else {})})
    return nodes


def _table_node(rows: list[list[str | None]]) -> Node:
    out = []
    for r, row in enumerate(rows):
        cells = []
        for value in row:
            text = (value or "").strip()
            para: Node = {"type": "paragraph", **({"content": _text_nodes(text, [])} if text else {})}
            cells.append({"type": "tableHeader" if r == 0 else "tableCell", "content": [para]})
        out.append({"type": "tableRow", "content": cells})
    return {"type": "table", "content": out}


def _pdf_images(page: Any, number: int, images: Images) -> list[tuple[int, float, Node]]:
    """The pictures on a page (logos, stamps), cropped from its rendering, each as a paragraph where it sits."""
    out = []
    page_area = float(page.width) * float(page.height)
    for img in page.images:
        x0, top, x1, bottom = (float(img[k]) for k in ("x0", "top", "x1", "bottom"))
        width, height = x1 - x0, bottom - top
        if width < 12 or height < 12 or width * height > page_area * 0.85:  # specks, and a scan's full-page image
            continue
        try:
            box = (max(x0, 0), max(top, 0), min(x1, float(page.width)), min(bottom, float(page.height)))
            picture = page.crop(box).to_image(resolution=144).original
            buf = io.BytesIO()
            picture.save(buf, format="PNG")
        except Exception:
            continue
        if not (src := images.add(buf.getvalue(), "image/png")):
            continue
        centered = abs((x0 + x1) / 2 - float(page.width) / 2) < float(page.width) * 0.05
        para: Node = {"type": "paragraph", "content": [_image_node(src, width * 96 / 72, height * 96 / 72)]}
        if centered:
            para["attrs"] = {"textAlign": "center"}
        elif x0 > float(page.width) / 2:
            para["attrs"] = {"textAlign": "right"}
        out.append((number, top, para))
    return out


def _is_letter(ch: str) -> bool:
    return bool(ch) and unicodedata.category(ch[0])[0] in "LN"


def _band(page: Any, top: float, bottom: float, images: Images) -> Node | None:
    """A full-width strip of the page (a letterhead's header or footer) as a picture paragraph; None if blank."""
    if bottom - top < 12:
        return None
    try:
        picture = page.crop((0, max(top, 0), float(page.width), min(bottom, float(page.height)))) \
            .to_image(resolution=144).original.convert("RGB")
    except Exception:
        return None
    # Trim blank rows; faint background shapes (a watermark) don't count as content.
    ink = picture.convert("L").point(lambda v: 255 if v < 215 else 0).getbbox()
    if ink is None:
        return None
    left, upper, right, lower = ink
    picture = picture.crop((0, max(upper - 8, 0), picture.width, min(lower + 8, picture.height)))
    buf = io.BytesIO()
    picture.save(buf, format="PNG")
    if not (src := images.add(buf.getvalue(), "image/png")):
        return None
    scale = 96 / 144  # rendered at 144 dpi, shown at CSS pixels (96 dpi)
    return {"type": "paragraph", "attrs": {"textAlign": "center"},
            "content": [_image_node(src, picture.width * scale, picture.height * scale)]}


def _stationery(page: Any) -> bool:
    """A page printed on letterhead: one picture covering it, with a real text layer on top (not a scan)."""
    page_area = float(page.width) * float(page.height)
    full = [i for i in page.images if (float(i["x1"]) - float(i["x0"])) * (float(i["bottom"]) - float(i["top"]))
            > page_area * 0.85]
    return bool(full) and sum(_is_letter(c["text"]) for c in page.chars) >= 50


def _letterhead(pdf: Any, images: Images) -> tuple[Node | None, Node | None]:
    """The letterhead's header (from the first page) and footer (from the last), when the pages are printed on one:
    their logos, contact details and stamps are part of the page's picture, above and below the text."""
    first, last = pdf.pages[0], pdf.pages[-1]
    if not _stationery(first):
        return None, None
    text_top = min(float(c["top"]) for c in first.chars if _is_letter(c["text"]))
    header = _band(first, 0, text_top - 4, images)
    footer = None
    if _stationery(last):
        text_bottom = max(float(c["bottom"]) for c in last.chars if _is_letter(c["text"]))
        footer = _band(last, text_bottom + 4, float(last.height), images)
    return header, footer


def pdf_to_doc(data: bytes, images: Images | None = None) -> Node:
    import pdfplumber  # heavy: only when a PDF is uploaded

    images = images or Images()
    items: list[tuple[int, float, Node | list[dict[str, Any]]]] = []  # (page, top, a table or a line of words)
    all_words: list[dict[str, Any]] = []
    widths: dict[int, float] = {}
    margins: dict[int, tuple[float, float]] = {}  # the text's left and right edges on each page
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        header, footer = _letterhead(pdf, images) if pdf.pages else (None, None)
        if header:
            items.append((0, -1.0, header))
        if footer:
            items.append((len(pdf.pages) - 1, float("inf"), footer))
        for number, page in enumerate(pdf.pages):
            widths[number] = float(page.width)
            tables = page.find_tables()
            boxes = [t.bbox for t in tables]
            for table in tables:
                items.append((number, float(table.bbox[1]), _table_node(table.extract())))
            items += _pdf_images(page, number, images)
            words = [
                w for w in page.extract_words(extra_attrs=["fontname", "size", "non_stroking_color"],
                                              use_text_flow=True, keep_blank_chars=False)
                if not any(x0 <= w["x0"] <= x1 and top <= w["top"] <= bottom for x0, top, x1, bottom in boxes)
            ]
            all_words += words
            page_lines = _lines(words)
            if page_lines:
                lefts = sorted(min(w["x0"] for w in ln) for ln in page_lines)
                rights = sorted(max(w["x1"] for w in ln) for ln in page_lines)
                margins[number] = (lefts[len(lefts) // 10], rights[-1 - len(rights) // 10])
            for line in page_lines:
                items.append((number, float(line[0]["top"]), line))
    if not all_words and not any(isinstance(i[2], dict) for i in items):
        return normalize({"type": "doc"})

    # The body text's font and size: the most common, by characters. Anything bigger reads as a heading.
    weights: dict[tuple[str, float], int] = {}
    for w in all_words:
        family, size, *_ = _word_style(w)
        weights[(family, size)] = weights.get((family, size), 0) + len(w["text"])
    body = max(weights, key=lambda k: weights[k]) if weights else ("", 0.0)
    sizes = sorted({_word_style(w)[1] for w in all_words if _word_style(w)[1] > body[1] * 1.15}, reverse=True)

    blocks: list[Node] = []
    previous: tuple[int, float, float] | None = None  # page, bottom, size of the last line in a paragraph
    previous_full = False
    for page, top, item in sorted(items, key=lambda i: (i[0], i[1])):
        if isinstance(item, dict):
            blocks.append(item)
            previous = None
            continue
        line = item
        text = " ".join(w["text"] for w in line)
        size = max(_word_style(w)[1] for w in line)
        all_bold = all(_word_style(w)[2] for w in line)
        x0, x1 = min(w["x0"] for w in line), max(w["x1"] for w in line)
        left_margin, right_margin = margins[page]
        page_width = widths[page]
        # Centred: clear of both text margins by about as much on each side (a wrapped line touches one of them).
        left_gap, right_gap = x0 - left_margin, right_margin - x1
        centered = left_gap > 20 and right_gap > 20 and abs(left_gap - right_gap) < page_width * 0.06
        arabic = bool(ARABIC.search(text))
        heading = size in sizes[:3] or (all_bold and len(text) < 90 and not text.endswith((".", ",", ";", ":")))
        runs = _runs(line, body)
        # A line close below the previous one, in the same size, belongs to its paragraph: as the same sentence when
        # the previous line ran to the far margin (it wrapped), else after a line break (it ended there on purpose).
        continues = (
            previous is not None and previous[0] == page and bool(blocks) and blocks[-1]["type"] == "paragraph"
            and not heading and not LIST_START.match(text) and abs(previous[2] - size) < 0.5
            and top - previous[1] < max(previous[2], size) * 0.9
        )
        if continues:
            last = blocks[-1].setdefault("content", [])
            if previous_full:
                if last and last[-1].get("type") == "text" and not last[-1]["text"].endswith(" "):
                    last[-1]["text"] += " "
            else:
                last.append({"type": "hardBreak"})
            last.extend(runs)
        else:
            attrs: dict[str, Any] = {}
            if centered:
                attrs["textAlign"] = "center"
            elif arabic:
                attrs["textAlign"] = "right"
            if heading:
                attrs["level"] = min(sizes.index(size) + 1, 3) if size in sizes else (3 if len(sizes) < 3 else 4)
            blocks.append({"type": "heading" if heading else "paragraph", **({"attrs": attrs} if attrs else {}),
                           "content": runs})
        previous = (page, float(max(w["bottom"] for w in line)), size)
        # Ran to the far margin: the far side is the left one for right-to-left text.
        previous_full = (x0 - left_margin < 30) if arabic else (right_margin - x1 < 30)
    return normalize({"type": "doc", "content": blocks})


def text_to_doc(text: str) -> Node:
    """Plain or Markdown text (a .txt/.md upload, the OCR of a scan) as a document."""
    return from_markdown(text)
