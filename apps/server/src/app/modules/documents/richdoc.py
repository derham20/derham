"""A contract's formatted text: a document in the editor's own format (TipTap / ProseMirror JSON).

It keeps what the original looked like (fonts, sizes, colours, alignment, headings, lists, tables), so analysing and
editing a contract never flattens it. Analysis, diffs and sections read `to_text()`: the same words as lines, with
headings as `#` lines, so they work exactly as they did on plain text.

A node: {"type": str, "attrs"?: {...}, "content"?: [nodes]} or a text node {"type": "text", "text": str, "marks"?: [...]}.
A mark: {"type": str, "attrs"?: {...}}. Only the types and attributes below are kept (normalize): a document from a
client or an import can't carry anything else.
"""

import json
import re
from html import escape
from typing import Any

from markdown_it import MarkdownIt

Node = dict[str, Any]

# Node types and the attributes each may carry, as the editor's extensions name them.
BLOCK_ATTRS: dict[str, set[str]] = {
    "paragraph": {"textAlign"},
    "heading": {"level", "textAlign"},
    "bulletList": set(),
    "orderedList": {"start"},
    "listItem": set(),
    "blockquote": set(),
    "horizontalRule": set(),
    "table": set(),
    "tableRow": set(),
    "tableHeader": {"colspan", "rowspan", "colwidth"},
    "tableCell": {"colspan", "rowspan", "colwidth"},
}
# Inline nodes and their attributes. An image sits in its paragraph (so a centred logo stays centred); its `src` is
# always one of the contract's own stored images, "images/<32 hex>.<ext>" (see IMAGE_SRC), served with the contract.
INLINE_ATTRS: dict[str, set[str]] = {"hardBreak": set(), "image": {"src", "alt", "width", "height"}}
INLINE_NODES = set(INLINE_ATTRS)
IMAGE_SRC = re.compile(r"^images/[0-9a-f]{32}\.(png|jpe?g|gif|webp)$")
MARK_ATTRS: dict[str, set[str]] = {
    "bold": set(),
    "italic": set(),
    "underline": set(),
    "strike": set(),
    "link": {"href"},
    "textStyle": {"color", "fontFamily", "fontSize", "backgroundColor"},
}
ALIGNMENTS = {"left", "center", "right", "justify"}
_COLOR = re.compile(r"^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|[a-zA-Z]{3,20})$")
_FONT_SIZE = re.compile(r"^\d{1,3}(\.\d+)?(px|pt|em|rem|%)$")
_FONT_FAMILY = re.compile(r"^[\w\s,'\"-]{1,120}$")
_HREF = re.compile(r"^(https?://|mailto:|#)", re.I)


def empty_doc() -> Node:
    return {"type": "doc", "content": [{"type": "paragraph"}]}


# --- normalize: keep only what the editor knows ------------------------------------------------------------------

def _clean_attrs(node_type: str, attrs: Any) -> dict[str, Any]:
    allowed = BLOCK_ATTRS.get(node_type, set()) | MARK_ATTRS.get(node_type, set()) | INLINE_ATTRS.get(node_type, set())
    if not isinstance(attrs, dict):
        return {}
    out: dict[str, Any] = {}
    for key, value in attrs.items():
        if key not in allowed or value is None:
            continue
        if key == "textAlign" and value in ALIGNMENTS and value != "left":
            out[key] = value
        elif key == "level" and isinstance(value, (int, float)) and 1 <= int(value) <= 6:
            out[key] = int(value)
        elif key in ("start", "colspan", "rowspan") and isinstance(value, (int, float)) and 1 <= int(value) <= 1000:
            out[key] = int(value)
        elif key == "colwidth" and isinstance(value, list) and value and all(
                isinstance(w, (int, float)) and 10 <= w <= 2000 for w in value):
            out[key] = [int(w) for w in value]  # column widths a table was resized to, in px
        elif key in ("color", "backgroundColor") and isinstance(value, str) and _COLOR.match(value.strip()):
            out[key] = value.strip()
        elif key == "fontSize" and isinstance(value, str) and _FONT_SIZE.match(value.strip()):
            out[key] = value.strip()
        elif key == "fontFamily" and isinstance(value, str) and _FONT_FAMILY.match(value.strip()):
            out[key] = value.strip()
        elif key == "href" and isinstance(value, str) and _HREF.match(value.strip()):
            out[key] = value.strip()
        elif key == "src" and isinstance(value, str) and IMAGE_SRC.match(value):
            out[key] = value
        elif key == "alt" and isinstance(value, str):
            out[key] = value[:300]
        elif key in ("width", "height") and isinstance(value, (int, float)) and 4 <= value <= 4000:
            out[key] = int(value)
    return out


def _clean_marks(marks: Any) -> list[Node]:
    out = []
    for mark in marks if isinstance(marks, list) else []:
        if isinstance(mark, dict) and mark.get("type") in MARK_ATTRS:
            attrs = _clean_attrs(mark["type"], mark.get("attrs"))
            if mark["type"] == "textStyle" and not attrs:
                continue  # a text style with nothing set
            if mark["type"] == "link" and "href" not in attrs:
                continue
            if all(m["type"] != mark["type"] for m in out):
                out.append({"type": mark["type"], **({"attrs": attrs} if attrs else {})})
    order = list(MARK_ATTRS)  # marks are a set: one fixed order, as the editor keeps them
    return sorted(out, key=lambda m: order.index(m["type"]))


def _clean_node(node: Any) -> Node | None:
    if not isinstance(node, dict):
        return None
    kind = node.get("type")
    if kind == "text":
        text = node.get("text")
        if not isinstance(text, str) or not text:
            return None
        marks = _clean_marks(node.get("marks"))
        return {"type": "text", "text": text, **({"marks": marks} if marks else {})}
    if kind in INLINE_NODES:
        attrs = _clean_attrs(kind, node.get("attrs"))
        if kind == "image" and "src" not in attrs:
            return None  # an image from anywhere but the contract's own store
        return {"type": kind, **({"attrs": attrs} if attrs else {})}
    if kind not in BLOCK_ATTRS:
        return None
    attrs = _clean_attrs(kind, node.get("attrs"))
    children = [c for c in (_clean_node(c) for c in node.get("content") or []) if c]
    out: Node = {"type": kind, **({"attrs": attrs} if attrs else {})}
    if children:
        out["content"] = children
    elif kind in ("listItem", "tableCell", "tableHeader", "blockquote"):
        out["content"] = [{"type": "paragraph"}]  # these must hold a block
    elif kind in ("bulletList", "orderedList", "table", "tableRow"):
        return None  # empty containers are dropped
    return out


def normalize(doc: Any) -> Node:
    """The document with only known nodes, marks and safe attribute values; never empty."""
    blocks = [b for b in (_clean_node(c) for c in (doc or {}).get("content") or []) if b] if isinstance(doc, dict) else []
    return {"type": "doc", "content": blocks or [{"type": "paragraph"}]}


# --- to text: what analysis reads -------------------------------------------------------------------------------

def _inline_text(node: Node) -> str:
    parts = []
    for child in node.get("content") or []:
        if child["type"] == "text":
            parts.append(child["text"])
        elif child["type"] == "hardBreak":
            parts.append("\n")
        else:
            parts.append(_inline_text(child))
    return "".join(parts)


def _block_text(node: Node, depth: int = 0) -> str:
    kind = node["type"]
    if kind == "heading":
        return "#" * node.get("attrs", {}).get("level", 1) + " " + _inline_text(node)
    if kind == "paragraph":
        return _inline_text(node)
    if kind == "horizontalRule":
        return "---"
    if kind in ("bulletList", "orderedList"):
        start = node.get("attrs", {}).get("start", 1)
        lines = []
        for i, item in enumerate(node.get("content") or []):
            bullet = "-" if kind == "bulletList" else f"{start + i}."
            body = "\n".join(_block_text(b, depth + 1) for b in item.get("content") or [])
            indent = "  " * depth
            first, *rest = body.split("\n") if body else [""]
            lines.append(f"{indent}{bullet} {first.lstrip()}")
            lines.extend(f"{indent}  {line.lstrip()}" if line.strip() else "" for line in rest)
        return "\n".join(lines)
    if kind == "blockquote":
        body = "\n\n".join(_block_text(b, depth) for b in node.get("content") or [])
        return "\n".join(f"> {line}" if line else ">" for line in body.split("\n"))
    if kind == "table":
        rows = []
        for r, row in enumerate(node.get("content") or []):
            cells = [" ".join(_block_text(b).replace("\n", " ") for b in cell.get("content") or [])
                     for cell in row.get("content") or []]
            rows.append("| " + " | ".join(cells) + " |")
            if r == 0 and any(c["type"] == "tableHeader" for c in row.get("content") or []):
                rows.append("|" + "---|" * len(cells))
        return "\n".join(rows)
    return _inline_text(node)


def to_text(doc: Node) -> str:
    """The document as text, one block after another, for analysis: headings become `#` lines."""
    return "\n\n".join(_block_text(b) for b in doc.get("content") or [])


def block_offsets(doc: Node) -> list[int]:
    """Where each top-level block starts in to_text(doc)."""
    offsets, pos = [], 0
    for block in doc.get("content") or []:
        offsets.append(pos)
        pos += len(_block_text(block)) + 2
    return offsets


# --- from Markdown: written contracts, templates, OCR ------------------------------------------------------------

_md = MarkdownIt("commonmark").enable("table").enable("strikethrough")


def _inline_nodes(tokens: list[Any]) -> list[Node]:
    nodes: list[Node] = []
    marks: list[Node] = []
    for tok in tokens:
        t = tok.type
        if t == "text" or t == "code_inline":
            if tok.content:
                nodes.append({"type": "text", "text": tok.content, **({"marks": list(marks)} if marks else {})})
        elif t in ("softbreak", "hardbreak"):
            nodes.append({"type": "hardBreak"})
        elif t.endswith("_open") and t[:-5] in ("strong", "em", "s"):
            marks.append({"type": {"strong": "bold", "em": "italic", "s": "strike"}[t[:-5]]})
        elif t.endswith("_close") and t[:-6] in ("strong", "em", "s"):
            name = {"strong": "bold", "em": "italic", "s": "strike"}[t[:-6]]
            marks = [m for m in marks if m["type"] != name]
        elif t == "link_open":
            marks.append({"type": "link", "attrs": {"href": tok.attrGet("href") or ""}})
        elif t == "link_close":
            marks = [m for m in marks if m["type"] != "link"]
        elif t == "html_inline":  # the old editor's underline button wrote <u>…</u>
            tag = tok.content.strip().lower()
            if tag == "<u>":
                marks.append({"type": "underline"})
            elif tag == "</u>":
                marks = [m for m in marks if m["type"] != "underline"]
    return nodes


def from_markdown(markdown: str) -> Node:
    """Markdown (or plain text) as a document: headings, lists, quotes, tables, bold/italic/strike/links."""
    tokens = _md.parse(markdown or "")
    root: Node = {"type": "doc", "content": []}
    stack: list[Node] = [root]

    def push(node: Node) -> None:
        stack[-1].setdefault("content", []).append(node)
        stack.append(node)

    containers = {
        "bullet_list_open": "bulletList", "ordered_list_open": "orderedList", "list_item_open": "listItem",
        "blockquote_open": "blockquote", "table_open": "table", "tr_open": "tableRow",
    }
    for tok in tokens:
        t = tok.type
        if t in containers:
            node: Node = {"type": containers[t]}
            if t == "ordered_list_open" and (start := tok.attrGet("start")) and int(start) != 1:
                node["attrs"] = {"start": int(start)}
            push(node)
        elif t in ("th_open", "td_open"):
            push({"type": "tableHeader" if t == "th_open" else "tableCell", "content": []})
            stack.append({"type": "paragraph"})
            stack[-2]["content"].append(stack[-1])
        elif t in ("th_close", "td_close"):
            stack.pop()
            stack.pop()
        elif t in ("bullet_list_close", "ordered_list_close", "list_item_close", "blockquote_close",
                   "table_close", "tr_close"):
            stack.pop()
        elif t == "heading_open":
            push({"type": "heading", "attrs": {"level": int(tok.tag[1])}})
        elif t == "paragraph_open":
            push({"type": "paragraph"})
        elif t in ("heading_close", "paragraph_close"):
            stack.pop()
        elif t == "inline":
            inline = _inline_nodes(tok.children or [])
            if inline:
                stack[-1].setdefault("content", []).extend(inline)
        elif t in ("fence", "code_block"):
            lines = tok.content.rstrip("\n").split("\n")
            content: list[Node] = []
            for i, line in enumerate(lines):
                if i:
                    content.append({"type": "hardBreak"})
                if line:
                    content.append({"type": "text", "text": line})
            stack[-1].setdefault("content", []).append({"type": "paragraph", **({"content": content} if content else {})})
        elif t == "hr":
            stack[-1].setdefault("content", []).append({"type": "horizontalRule"})
        elif t == "html_block":
            text = re.sub(r"<[^>]+>", "", tok.content).strip()
            if text:
                stack[-1].setdefault("content", []).append({"type": "paragraph", "content": [{"type": "text", "text": text}]})
    return normalize(root)


# --- to HTML: PDF export ----------------------------------------------------------------------------------------

def _style(attrs: dict[str, Any]) -> str:
    css = {
        "color": attrs.get("color"), "font-family": attrs.get("fontFamily"), "font-size": attrs.get("fontSize"),
        "background-color": attrs.get("backgroundColor"), "text-align": attrs.get("textAlign"),
    }
    return "; ".join(f"{k}: {escape(str(v))}" for k, v in css.items() if v)


def _inline_html(node: Node) -> str:
    out = []
    for child in node.get("content") or []:
        if child["type"] == "hardBreak":
            out.append("<br>")
            continue
        if child["type"] == "image":
            a = child.get("attrs") or {}
            size = "".join(f' {k}="{a[k]}"' for k in ("width", "height") if k in a)
            out.append(f'<img src="{escape(a.get("src", ""))}" alt="{escape(a.get("alt", ""))}"{size}>')
            continue
        if child["type"] != "text":
            continue
        html = escape(child["text"])
        for mark in reversed(child.get("marks") or []):
            attrs = mark.get("attrs") or {}
            match mark["type"]:
                case "bold":
                    html = f"<b>{html}</b>"
                case "italic":
                    html = f"<i>{html}</i>"
                case "underline":
                    html = f"<u>{html}</u>"
                case "strike":
                    html = f"<s>{html}</s>"
                case "link":
                    html = f'<a href="{escape(attrs.get("href", ""))}">{html}</a>'
                case "textStyle":
                    html = f'<span style="{_style(attrs)}">{html}</span>'
        out.append(html)
    return "".join(out)


_STRONG = re.compile(r"(?P<rtl>[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF])|(?P<ltr>[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF])")


def direction(node: Node) -> str:
    """"rtl" or "ltr" from the first strongly directional letter, as a browser's dir="auto" decides."""
    m = _STRONG.search(_block_text(node) if node["type"] not in ("text",) else node.get("text", ""))
    return "rtl" if m and m.group("rtl") else "ltr"


def _block_html(node: Node) -> str:
    kind, attrs = node["type"], node.get("attrs") or {}
    # Each paragraph runs in its own text's direction (Arabic right to left), as the editor shows it.
    dir_ = f' dir="{direction(node)}"'
    style = f'{dir_} style="{_style(attrs)}"' if _style(attrs) else dir_
    inner = "".join(_block_html(c) for c in node.get("content") or [])
    match kind:
        case "paragraph":
            return f"<p{style}>{_inline_html(node)}</p>"
        case "heading":
            level = attrs.get("level", 1)
            return f"<h{level}{style}>{_inline_html(node)}</h{level}>"
        case "bulletList":
            return f"<ul>{inner}</ul>"
        case "orderedList":
            start = f' start="{attrs["start"]}"' if "start" in attrs else ""
            return f"<ol{start}>{inner}</ol>"
        case "listItem":
            return f"<li{dir_}>{inner}</li>"
        case "blockquote":
            return f"<blockquote>{inner}</blockquote>"
        case "horizontalRule":
            return "<hr>"
        case "table":
            return f'<table border="1" width="100%">{inner}</table>'
        case "tableRow":
            return f"<tr>{inner}</tr>"
        case "tableHeader" | "tableCell":
            tag = "th" if kind == "tableHeader" else "td"
            span = "".join(f' {k}="{attrs[k]}"' for k in ("colspan", "rowspan") if k in attrs)
            return f"<{tag}{span}>{inner}</{tag}>"
    return ""


def to_html(doc: Node) -> str:
    return "".join(_block_html(b) for b in doc.get("content") or [])


# --- a contract's document ----------------------------------------------------------------------------------------

def image_names(doc: Node) -> list[str]:
    """The stored image names ("<hex>.<ext>") the document shows."""
    names: list[str] = []
    for node in doc.get("content") or []:
        if node.get("type") == "image" and (src := (node.get("attrs") or {}).get("src")):
            names.append(src.removeprefix("images/"))
        names += image_names(node)
    return names


def doc_of(content_doc: Any, content: str) -> Node:
    """The contract's formatted document: the saved one, else (written before documents existed) its text's."""
    if isinstance(content_doc, str):
        content_doc = json.loads(content_doc)
    return normalize(content_doc) if isinstance(content_doc, dict) and content_doc.get("content") else from_markdown(content)


def _restyle(nodes: list[Node], marks: list[Node]) -> list[Node]:
    """New text taking the look (font, size, colour) of the text it replaces."""
    out = []
    for node in nodes:
        if node["type"] == "text":
            own = {m["type"] for m in node.get("marks") or []}
            merged = (node.get("marks") or []) + [m for m in marks if m["type"] not in own]
            out.append({**node, **({"marks": merged} if merged else {})})
        else:
            out.append({**node, **({"content": _restyle(node["content"], marks)} if node.get("content") else {})})
    return out


def _first_marks(nodes: list[Node]) -> list[Node]:
    for node in nodes:
        if node["type"] == "text":
            return node.get("marks") or []
        if found := _first_marks(node.get("content") or []):
            return found
    return []


def replace_text(doc: Node, old: str, new: str) -> Node | None:
    """The document with `old` (text as to_text gives it) replaced by `new`, keeping the formatting around it.

    Inside one run of text: only those characters change. Spanning whole blocks: those blocks are replaced by the
    new text's paragraphs, in the look of the text they replace. None when `old` isn't found that way.
    """
    doc = normalize(doc)
    if not old:
        return None
    for block in doc["content"]:  # within one text run: the formatting stays exactly
        for node in block.get("content") or []:
            if node["type"] == "text" and old in node["text"]:
                node["text"] = node["text"].replace(old, new, 1)
                return normalize(doc)
    text = to_text(doc)
    start = text.find(old)
    if start < 0:
        return None
    offsets = block_offsets(doc)
    ends = [o + len(_block_text(b)) for o, b in zip(offsets, doc["content"])]
    end = start + len(old.rstrip())
    first = next((i for i, o in enumerate(offsets) if o == start), None)
    last = next((i for i, e in enumerate(ends) if e == end), None)
    if first is None or last is None or last < first:
        return None
    replaced = doc["content"][first:last + 1]
    blocks = from_markdown(new)["content"]
    blocks = _restyle(blocks, [m for m in _first_marks(replaced) if m["type"] == "textStyle"])
    align = (replaced[0].get("attrs") or {}).get("textAlign")
    if align:
        for b in blocks:
            if b["type"] in ("paragraph", "heading"):
                b.setdefault("attrs", {})["textAlign"] = align
    doc["content"][first:last + 1] = blocks
    return normalize(doc)
