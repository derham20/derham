"""A contract's formatted document as a PDF (FR-EXP-01, and the latest version shown beside the editor).

WeasyPrint lays out the document's HTML: Pango shapes Arabic and orders mixed Arabic/Latin lines, and each paragraph
runs in its own text's direction. Fonts, sizes, colours, alignment, lists, tables and pictures are kept; a font the
server doesn't have prints in one of the same size (see the Dockerfile).
"""

from html import escape

from app.core.errors import AppError
from app.modules.documents.richdoc import Node, to_html

BASE = "https://contract.invalid/"  # pictures are "images/<name>": resolved against this, then served from memory

STYLE = """
@page { size: A4; margin: 20mm 18mm; }
body { font-family: "DejaVu Sans", "Amiri", sans-serif; font-size: 10.5pt; line-height: 1.5; color: #111; }
p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote { unicode-bidi: plaintext; margin: 0 0 0.45em; }
h1 { font-size: 18pt; } h2 { font-size: 15pt; } h3 { font-size: 13pt; } h4, h5, h6 { font-size: 11pt; }
.doc-title { font-size: 16pt; font-weight: bold; margin-bottom: 1em; }
ul, ol { padding-inline-start: 1.4em; margin: 0 0 0.5em; }
li > p { margin: 0; }
table { border-collapse: collapse; width: 100%; margin: 0.4em 0 0.8em; }
td, th { border: 1px solid #999; padding: 3pt 5pt; vertical-align: top; }
th { background: #f2f2f2; }
blockquote { border-inline-start: 3px solid #ccc; padding-inline-start: 0.8em; color: #444; }
img { max-width: 100%; height: auto; }
a { color: #c2410c; }
"""


def render_pdf(title: str | None, doc: Node, pictures: dict[str, bytes] | None = None) -> bytes:
    """The document as a PDF; `title` printed above it (an export), or None (the document as it is)."""
    try:
        from weasyprint import HTML  # needs Pango (in the server image)
        from weasyprint.urls import URLFetcher, URLFetcherResponse
    except OSError as exc:
        raise AppError(503, "PDF export is unavailable: the PDF engine isn't installed on the server") from exc

    found = pictures or {}

    class ContractPictures(URLFetcher):
        """Only the contract's own pictures, from memory: nothing is fetched from the network."""

        def fetch(self, url: str, headers: object = None) -> URLFetcherResponse:
            name = url.removeprefix(BASE + "images/")
            if not url.startswith(BASE + "images/") or name not in found:
                raise ValueError(f"not one of the contract's pictures: {url}")
            kind = "jpeg" if name.endswith((".jpg", ".jpeg")) else name.rsplit(".", 1)[-1]
            return URLFetcherResponse(url, body=found[name], headers={"Content-Type": f"image/{kind}"})

    heading = f'<div class="doc-title" dir="auto">{escape(title)}</div>' if title else ""
    page = f'<!doctype html><html><head><meta charset="utf-8"><style>{STYLE}</style></head>' \
           f"<body>{heading}{to_html(doc)}</body></html>"
    pdf = HTML(string=page, base_url=BASE, url_fetcher=ContractPictures()).write_pdf()
    assert pdf is not None
    return pdf
