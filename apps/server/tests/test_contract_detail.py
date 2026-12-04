import pytest

from app.core.llm import LLMError
from app.modules.contracts import pipeline, service
from helpers import add_member, create_contract, signup
from test_pipeline import CLAUSES, COMPLIANCE, wait_for

SIGNATURE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


@pytest.fixture
def fake_llm(monkeypatch):
    async def fake_chat_json(messages, schema):
        if schema is pipeline.ExtractionResult:
            return schema.model_validate(CLAUSES)
        if schema is pipeline.ComplianceResult:
            return schema.model_validate(COMPLIANCE)
        return schema.model_validate({
            "text": "Le client paie sous 60 jours.", "rationale": "Aligns with the 60-day cap.",
            "addressed_finding_ids": ["f1", "f404"],
        })

    monkeypatch.setattr(pipeline, "chat_json", fake_chat_json)
    monkeypatch.setattr(service, "chat_json", fake_chat_json)


def analysed_contract(client):
    """A contract with clauses and a compliance result."""
    c = create_contract(client, content="# Contrat\n\nLe client paie sous 120 jours.\n\nDroit algérien.")
    wait_for(client, client.post(f"/contract/{c['_id']}/extract-clauses").json()["job_id"])
    wait_for(client, client.post(f"/contract/{c['_id']}/compliance-check").json()["job_id"])
    return client.get(f"/contract/{c['_id']}").json()


def test_get_and_treatment_status(client, fake_llm):
    signup(client)
    c = create_contract(client)
    assert client.get(f"/contract/{c['_id']}").json()["_id"] == c["_id"]
    ts = client.get(f"/contract/{c['_id']}/treatment-status").json()
    assert ts["treated"] is False and ts["next_action"] == "extract_clauses" and ts["active_job"] is None

    c = analysed_contract(client)
    ts = client.get(f"/contract/{c['_id']}/treatment-status").json()
    assert ts["treated"] is True and ts["next_action"] is None
    assert client.get("/contract/00000000-0000-0000-0000-000000000000").status_code == 404


def test_update_with_stale_version_is_409_with_current_state(client, fake_llm):
    signup(client)
    c = create_contract(client)
    ok = client.patch(f"/contract/{c['_id']}", json={"name": "Renamed", "expected_version": 1})
    assert ok.status_code == 200 and ok.json()["version"] == 2 and ok.json()["file_name"] == "Renamed"

    stale = client.patch(f"/contract/{c['_id']}", json={"name": "Mine", "expected_version": 1})
    assert stale.status_code == 409
    details = stale.json()["error"]["extra_details"]
    assert details["current_version"] == 2 and details["current_name"] == "Renamed"
    assert details["current_content"] == c["content"]


def test_content_edit_reruns_pipeline(client, fake_llm):
    signup(client)
    c = analysed_contract(client)
    res = client.patch(f"/contract/{c['_id']}", json={"content": c["content"] + "\n\nNouvel article.", "expected_version": c["version"]})
    assert res.status_code == 200
    job = res.json()["active_job"]
    assert job is not None and job["job_type"] == "extract_clauses"
    # Saving again while it runs is refused, not silently lost.
    assert client.patch(f"/contract/{c['_id']}", json={"name": "x", "expected_version": res.json()["version"]}).status_code == 409
    done = wait_for(client, job["job_id"])
    assert done["status"] == "completed" and done["job_type"] == "compliance_check"
    after = client.get(f"/contract/{c['_id']}").json()
    assert after["content"].endswith("Nouvel article.")  # the pipeline never overwrites saved text
    assert after["extraction"]["status"] == "done" and after["compliance"]["status"] == "done"


def test_clause_edit_marks_compliance_stale_and_updates_text(client, fake_llm):
    signup(client)
    c = analysed_contract(client)
    res = client.patch(f"/contract/{c['_id']}/clauses/c1", json={"text": "Le client paie sous 60 jours.", "expected_version": c["version"]})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["compliance"]["status"] == "stale"
    assert body["clauses"][0]["text"] == "Le client paie sous 60 jours."
    assert "60 jours" in body["content"] and "120 jours" not in body["content"]
    assert client.patch(f"/contract/{c['_id']}/clauses/nope", json={"text": "x"}).status_code == 404


def test_regenerate_proposes_without_saving(client, fake_llm):
    signup(client)
    c = analysed_contract(client)
    res = client.post(f"/contract/{c['_id']}/clauses/c1/regenerate").json()
    assert res["text"] == "Le client paie sous 60 jours."
    assert res["addressed_finding_ids"] == ["f1"]  # f404 isn't a finding of this clause
    assert client.get(f"/contract/{c['_id']}").json()["version"] == c["version"]


def test_regenerate_reports_llm_failure(client, fake_llm, monkeypatch):
    signup(client)
    c = analysed_contract(client)

    async def broken(messages, schema):
        raise LLMError("The AI service is unreachable (ConnectError)")

    monkeypatch.setattr(service, "chat_json", broken)
    res = client.post(f"/contract/{c['_id']}/clauses/c1/regenerate")
    assert res.status_code == 503 and "unreachable" in res.json()["error"]["message"]


def test_status_workflow_and_signature(client):
    signup(client)
    c = create_contract(client)
    cid = c["_id"]
    status = lambda s, **kw: client.patch(f"/contract/{cid}/status", json={"status": s, **kw})  # noqa: E731

    assert status("signed").status_code == 409  # draft can't jump to signed
    assert status("under_review").json()["status"] == "under_review"
    assert status("approved").json()["status"] == "approved"
    assert status("signed").status_code == 422  # signature required
    signed = status("signed", signature_image=SIGNATURE).json()
    assert signed["status"] == "signed" and signed["signature"]["signer_name"] == "Test User"
    assert status("under_review").status_code == 409  # signed is final, so the signature can't change


def test_only_admins_approve(client):
    signup(client)
    c = create_contract(client)
    client.patch(f"/contract/{c['_id']}/status", json={"status": "under_review"})
    add_member(client, "editor@acme.dz", "editor")
    res = client.patch(f"/contract/{c['_id']}/status", json={"status": "approved"})
    assert res.status_code == 403


def test_bad_signature_is_422(client):
    signup(client)
    c = create_contract(client)
    for s in ("under_review", "approved"):
        client.patch(f"/contract/{c['_id']}/status", json={"status": s})
    res = client.patch(f"/contract/{c['_id']}/status", json={"status": "signed", "signature_image": "javascript:alert(1)"})
    assert res.status_code == 422


def test_versions_record_every_save(client):
    signup(client)
    c = create_contract(client, content="line one")
    client.patch(f"/contract/{c['_id']}", json={"content": "line one\nline two", "expected_version": 1})
    versions = client.get(f"/contract/{c['_id']}/versions").json()
    assert [v["version"] for v in versions] == [2, 1]
    assert versions[0]["diff_summary"] == {"lines_added": 1, "lines_removed": 0, "changed": True}
    assert versions[0]["changed_fields"] == ["content"]
    assert len(versions[0]["content_hash"]) == 64


def test_export_pdf_with_arabic(client):
    signup(client)
    c = create_contract(client, name="عقد توريد", content="# Article 1\n\nLe prix est en DZD.\n\nالمادة الأولى: الثمن")
    res = client.get(f"/contract/{c['_id']}/export.pdf")
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/pdf"
    assert res.content.startswith(b"%PDF")
    assert "filename*=UTF-8''" in res.headers["content-disposition"]
