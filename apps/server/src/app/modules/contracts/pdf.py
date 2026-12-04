"""PDF export of a contract's Markdown (FR-EXP-01). Arabic needs a Unicode font + text shaping."""

import re
from pathlib import Path

from fpdf import FPDF

from app.core.errors import AppError

FONT_DIRS = [Path("/usr/share/fonts/truetype/dejavu"), Path("/usr/share/fonts/TTF"), Path("/usr/share/fonts/dejavu")]


def _font(name: str) -> str:
    for d in FONT_DIRS:
        if (d / name).exists():
            return str(d / name)
    raise AppError(503, "PDF export is unavailable: the DejaVu font isn't installed on the server")


def render_pdf(title: str, content: str) -> bytes:
    pdf = FPDF()
    pdf.add_font("DejaVu", "", _font("DejaVuSans.ttf"))
    pdf.add_font("DejaVu", "B", _font("DejaVuSans-Bold.ttf"))
    pdf.set_text_shaping(True)  # joins and orders Arabic glyphs (uharfbuzz)
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.add_page()
    pdf.set_font("DejaVu", "B", 16)
    pdf.multi_cell(0, 9, title, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    for line in content.splitlines():
        heading = re.match(r"^(#{1,6})\s+(.*)", line)
        text = re.sub(r"(\*\*|__|`)", "", (heading.group(2) if heading else line)).strip()
        if heading:
            pdf.ln(2)
            pdf.set_font("DejaVu", "B", max(15 - 1.5 * len(heading.group(1)), 10))
            pdf.multi_cell(0, 7, text, new_x="LMARGIN", new_y="NEXT")
            pdf.set_font("DejaVu", "", 10.5)
        elif text:
            pdf.set_font("DejaVu", "", 10.5)
            pdf.multi_cell(0, 5.5, text, new_x="LMARGIN", new_y="NEXT")
        else:
            pdf.ln(3)
    return bytes(pdf.output())
