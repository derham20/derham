"""Pictures in contracts (logos, stamps, icons): kept from the upload, served with the contract, added in the editor."""

import io

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches
from fpdf import FPDF
from PIL import Image

from app.modules.documents.importers import Images, pdf_to_doc
from helpers import create_contract, signup


def png(color=(200, 0, 0), size=(120, 60)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def docx_with_logo() -> bytes:
    doc = Document()
    letterhead = doc.add_paragraph()
    letterhead.alignment = WD_ALIGN_PARAGRAPH.CENTER
    letterhead.add_run().add_picture(io.BytesIO(png()), width=Inches(1.25))
    doc.add_paragraph("Contrat de vente entre les parties.")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def images_in(doc):
    for node in doc.get("content") or []:
        if node.get("type") == "image":
            yield node
        yield from images_in(node)


def upload(client, name, data):
    res = client.post("/contract/upload", files={"file": (name, data, "application/octet-stream")}, data={"category": "x"})
    assert res.status_code == 201, res.text
    return res.json()


def test_a_docx_logo_stays_in_place_and_is_served_with_the_contract(client):
    signup(client)
    c = upload(client, "letter.docx", docx_with_logo())
    letterhead = c["content_doc"]["content"][0]
    assert letterhead["attrs"] == {"textAlign": "center"}  # the logo stays centred, through its paragraph
    [logo] = images_in(c["content_doc"])
    assert logo["attrs"]["src"].startswith("images/") and logo["attrs"]["width"] == 120
    res = client.get(f"/contract/{c['_id']}/{logo['attrs']['src']}")
    assert res.status_code == 200 and res.headers["content-type"] == "image/png"
    assert Image.open(io.BytesIO(res.content)).size == (120, 60)
    assert "Contrat de vente" in c["content"]  # the picture adds nothing to the text the analysis reads

    client.post("/auth/logout")
    signup(client, "spy@other.dz", org="Other")
    assert client.get(f"/contract/{c['_id']}/{logo['attrs']['src']}").status_code == 404


def test_a_picture_added_in_the_editor_is_stored_and_only_own_pictures_are_kept(client):
    signup(client)
    c = create_contract(client)
    res = client.post(f"/contract/{c['_id']}/images", files={"file": ("stamp.png", png((0, 0, 200)), "image/png")})
    assert res.status_code == 201
    src = res.json()["src"]
    assert client.get(f"/contract/{c['_id']}/{src}").status_code == 200
    bad = client.post(f"/contract/{c['_id']}/images", files={"file": ("x.png", b"<svg onload=alert(1)>", "image/png")})
    assert bad.status_code == 415

    doc = {"type": "doc", "content": [{"type": "paragraph", "content": [
        {"type": "image", "attrs": {"src": src, "width": 80, "height": 40}},
        {"type": "image", "attrs": {"src": "https://tracker.example/pixel.png"}},
        {"type": "text", "text": "Cachet de la société"}]}]}
    saved = client.patch(f"/contract/{c['_id']}", json={"content_doc": doc, "expected_version": 1})
    assert saved.status_code == 200, saved.text
    assert [i["attrs"]["src"] for i in images_in(saved.json()["content_doc"])] == [src]  # the outside one is dropped
    assert client.get(f"/contract/{c['_id']}/images/passwd").status_code == 404  # only stored image names
    assert client.get(f"/contract/{c['_id']}/images/{'a' * 32}.png").status_code == 404  # none stored


def test_a_pdf_logo_is_cropped_from_its_page():
    pdf = FPDF()
    pdf.add_page()
    pdf.image(io.BytesIO(png((0, 120, 0), (200, 100))), x=80, y=10, w=50)  # centred near the top
    pdf.set_font("Helvetica", "", 11)
    pdf.set_y(50)
    pdf.multi_cell(0, 6, "Le vendeur livre les marchandises au lieu convenu, dans les delais prevus au contrat.")
    images = Images()
    doc = pdf_to_doc(bytes(pdf.output()), images)
    first = doc["content"][0]
    assert first["attrs"] == {"textAlign": "center"} and first["content"][0]["type"] == "image"
    [(data, kind)] = images.files.values()
    assert kind == "image/png" and Image.open(io.BytesIO(data)).size[0] > 100
