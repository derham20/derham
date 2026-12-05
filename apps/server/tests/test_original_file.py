"""GET /contract/{id}/file (#27): the uploaded original, for the contract page's "Original file" view."""

import io

from pypdf import PdfWriter

from helpers import add_member, create_contract, share_with, signup


def blank_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def upload(client, file_name, data, content_type, name=None):
    form = {"category": "supply", **({"name": name} if name else {})}
    res = client.post("/contract/upload", files={"file": (file_name, data, content_type)}, data=form)
    assert res.status_code == 201, res.text
    return res.json()


def test_an_upload_serves_its_original_bytes_and_type(client):
    signup(client)
    pdf = blank_pdf()
    c = upload(client, "Contrat de vente.pdf", pdf, "application/pdf")
    res = client.get(f"/contract/{c['_id']}/file")
    assert res.status_code == 200 and res.content == pdf
    assert res.headers["content-type"] == "application/pdf"
    assert res.headers["content-disposition"] == "inline; filename*=UTF-8''Contrat%20de%20vente.pdf"

    # Renamed on upload to a name without an extension: the type still tells the viewer what it is.
    photo = upload(client, "IMG_0042.jpg", b"\xff\xd8\xff fake jpeg", "image/jpeg", name="Bail commercial")
    res = client.get(f"/contract/{photo['_id']}/file")
    assert res.content == b"\xff\xd8\xff fake jpeg" and res.headers["content-type"] == "image/jpeg"
    assert "IMG_0042.jpg" in res.headers["content-disposition"]  # the file's own name, not the contract's


def test_a_written_contract_has_no_original(client):
    signup(client)
    c = create_contract(client)
    res = client.get(f"/contract/{c['_id']}/file")
    assert res.status_code == 404 and res.json()["error"]["message"] == "This contract has no original file"


def test_members_see_it_and_other_orgs_dont(client):
    signup(client)
    c = upload(client, "deal.pdf", blank_pdf(), "application/pdf")
    add_member(client, "member@acme.dz", "member")  # now logged in as the member
    assert client.get(f"/contract/{c['_id']}/file").status_code == 404  # not assigned to them yet
    share_with(client, c["_id"], "member@acme.dz")
    assert client.get(f"/contract/{c['_id']}/file").status_code == 200

    client.post("/auth/logout")
    signup(client, "spy@other.dz", org="Other")
    assert client.get(f"/contract/{c['_id']}/file").status_code == 404


def test_the_latest_version_follows_each_save_and_the_upload_stays(client, monkeypatch):
    from app.modules.contracts import pdf as pdf_module, service as service_module

    rendered: list[str] = []

    def fake_render(title, doc, pictures=None):  # the real one needs the server's fonts
        from app.modules.documents.richdoc import to_text

        rendered.append(to_text(doc))
        return b"%PDF-1.7 " + to_text(doc).encode()

    monkeypatch.setattr(pdf_module, "render_pdf", fake_render)
    async def no_job(*args, **kwargs):
        return "job"

    monkeypatch.setattr(service_module.ContractService, "start_job", no_job)
    signup(client)
    original = blank_pdf()
    c = upload(client, "Contrat de vente.pdf", original, "application/pdf")
    client.patch(f"/contract/{c['_id']}", json={"content": "# Contrat\n\nLe client paie sous 30 jours.", "expected_version": 1})

    latest = client.get(f"/contract/{c['_id']}/file/latest")
    assert latest.status_code == 200 and latest.headers["content-type"] == "application/pdf"
    assert b"sous 30 jours" in latest.content
    assert "Contrat%20de%20vente%20%28v2%29.pdf" in latest.headers["content-disposition"]
    assert client.get(f"/contract/{c['_id']}/file/latest").content == latest.content
    assert len(rendered) == 1  # made once per version, then kept
    assert client.get(f"/contract/{c['_id']}/file").content == original  # the upload is untouched

    client.patch(f"/contract/{c['_id']}", json={"content": "Le client paie sous 15 jours.", "expected_version": 2})
    assert b"sous 15 jours" in client.get(f"/contract/{c['_id']}/file/latest").content
