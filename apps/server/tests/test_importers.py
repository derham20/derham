"""Uploads keep their look: a DOCX's and a PDF's fonts, sizes, colours, alignment, headings, lists and tables."""

import io

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
from docx.shared import Pt, RGBColor
from fpdf import FPDF

from app.modules.documents.importers import docx_to_doc, pdf_to_doc
from app.modules.documents.richdoc import to_text


def styled_docx() -> bytes:
    doc = Document()
    title = doc.add_heading("Contrat de vente", level=1)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    run = p.add_run("Le client paie ")
    run.font.name, run.font.size = "Times New Roman", Pt(12)
    red = p.add_run("sous 60 jours")
    red.bold, red.underline = True, True
    red.font.color.rgb = RGBColor(0xC0, 0x00, 0x00)
    red.font.highlight_color = WD_COLOR_INDEX.YELLOW
    doc.add_paragraph("Prix", style="List Number")
    doc.add_paragraph("Livraison", style="List Number")
    doc.add_paragraph("Une remarque", style="List Bullet")
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text, table.cell(0, 1).text = "Article", "Montant"
    table.cell(1, 0).merge(table.cell(1, 1)).text = "Total: 1 000 DZD"
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_a_docx_keeps_its_fonts_colours_layout_lists_and_tables():
    doc = docx_to_doc(styled_docx())
    kinds = [b["type"] for b in doc["content"]]
    assert kinds == ["heading", "paragraph", "orderedList", "bulletList", "table"]
    heading, para, numbered, _, table = doc["content"]
    assert heading["attrs"] == {"level": 1, "textAlign": "center"}
    assert para["attrs"] == {"textAlign": "justify"}
    plain, red = para["content"]
    assert {"type": "textStyle", "attrs": {"fontFamily": "Times New Roman", "fontSize": "12pt"}} in plain["marks"]
    assert [m["type"] for m in red["marks"]] == ["bold", "underline", "textStyle"]
    assert red["marks"][-1]["attrs"] == {"color": "#C00000", "backgroundColor": "#ffff00"}
    assert [i["content"][0]["content"][0]["text"] for i in numbered["content"]] == ["Prix", "Livraison"]
    merged = table["content"][1]["content"]
    assert len(merged) == 1 and merged[0]["attrs"] == {"colspan": 2}
    assert "1. Prix" in to_text(doc) and "| Article | Montant |" in to_text(doc)


def styled_pdf() -> bytes:
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 20)
    pdf.cell(0, 12, "CONTRAT DE VENTE", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 11)
    pdf.multi_cell(0, 6, "Le client paie le prix convenu a la livraison des marchandises, "
                         "selon les conditions ci-dessous et sans autre formalite.", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)
    pdf.set_text_color(192, 0, 0)
    pdf.cell(0, 6, "Penalite de retard: 1% par jour.", new_x="LMARGIN", new_y="NEXT")
    return bytes(pdf.output())


def test_a_pdf_keeps_its_headings_sizes_colours_and_paragraphs():
    doc = pdf_to_doc(styled_pdf())
    heading, *rest = doc["content"]
    assert heading["type"] == "heading" and heading["attrs"]["textAlign"] == "center"
    assert heading["content"][0]["text"] == "CONTRAT DE VENTE"
    assert {"type": "bold"} in heading["content"][0]["marks"]
    # The wrapped lines are one paragraph, in the body font (no size or family marked on it).
    body = rest[0]
    assert body["type"] == "paragraph" and to_text({"type": "doc", "content": [body]}).startswith("Le client paie")
    assert "sans autre formalite." in to_text({"type": "doc", "content": [body]})
    red = next(b for b in rest if "Penalite" in to_text({"type": "doc", "content": [b]}))
    style = next(m for m in red["content"][0]["marks"] if m["type"] == "textStyle")
    assert style["attrs"]["color"] == "#c00000"


def test_arabic_pdf_text_comes_out_in_reading_order():
    """PDFs keep Arabic as drawn: letters left to right in presentation forms, brackets mirrored. These are the
    pieces a real contract's line "المادة (1): موضوع العقد" and "… | Back-End Developer" came as."""
    from app.modules.documents.importers import _lines

    def word(text, x0, x1, top=100):
        return {"text": text, "x0": x0, "x1": x1, "top": top, "bottom": top + 10, "size": 11}

    [article] = _lines([word("ةدﺎﻣﻟا", 516, 540), word(")", 512, 515), word("1", 508, 512), word(":(", 499, 508),
                        word("عوﺿوﻣ", 466, 497), word("دﻘﻌﻟا", 444, 464)])
    assert [w["text"] for w in article] == ["المادة", "(", "1", "):", "موضوع", "العقد"]
    [title] = _lines([word("ﻲﻔﯾظوﻟا", 470, 500), word("|", 300, 303), word("Back-End", 160, 215),
                      word("Developer", 220, 280)])  # drawn left to right, as Latin is
    assert [w["text"] for w in title] == ["الوظیفي", "|", "Back-End", "Developer"]
