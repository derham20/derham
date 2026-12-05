import asyncio
import io
import json
import time
import uuid

import asyncpg
import pytest
from docx import Document

from app.core import storage
from app.core.errors import AppError
from app.core.llm import LLMError
from app.modules.contracts import compliance, key_facts, pipeline
from conftest import ADMIN_DSN, TEST_DB
from helpers import create_contract, signup

CLAUSES = {"clauses": [
    {"start_line": 1, "heading": "Paiement", "level": 1, "type": "payment", "confidence": 0.9},
    {"start_line": 3, "heading": "Droit applicable", "level": 1, "type": "governing_law", "confidence": 0.95},
]}
SUMMARY = {"executive_summary": "Mostly fine.", "recommendation": "Revise payment terms.",
           "required_actions": ["Cap payment at 60 days"]}


def fake_answer(messages, schema):
    """The AI, as the pipeline asks it: clauses, then routing, verdicts and a summary for the compliance check. Its
    slips (a clause or rule that doesn't exist) must not reach the results."""
    if schema is pipeline.ExtractionResult:
        return CLAUSES
    if schema is key_facts.Research:
        return {"fields": [{"key": "payment_term", "label": "Payment term", "description": "When the buyer pays."},
                           {"key": "Not A Key!", "label": "x"}]}
    if schema is key_facts.Facts:
        return {"facts": [{"key": "payment_term", "value": "120 days", "excerpt": "120 jours", "line": 1}]}
    payload = json.loads(messages[-1]["content"])
    if schema is compliance.Routing:
        ids = [r["rule_id"] for r in payload["rules"]]
        return {"clauses": [{"clause_id": "c1", "rule_ids": ids}, {"clause_id": "c99", "rule_ids": ids}],
                "document_rule_ids": ["r404"]}
    if schema is compliance.Verdicts:
        given = [r["rule_id"] for r in payload["rules"]]
        return {"verdicts": [
            {"rule_id": rid, "status": "non_compliant" if n == 0 else "compliant", "reason": "120 days exceeds 60.",
             "excerpt": "120 jours", "fix": "Cap at 60 days", "confidence": 90} for n, rid in enumerate(given)
        ] + [{"rule_id": "r999", "status": "non_compliant", "reason": "made up"}]}
    if schema is compliance.Summary:
        return SUMMARY
    raise AssertionError(f"unexpected call for {schema.__name__}")


def install_fake_llm(monkeypatch, calls=None):
    async def fake_chat_json(messages, schema, **kwargs):
        if calls is not None:
            calls.append(schema.__name__)
        return schema.model_validate(fake_answer(messages, schema))

    monkeypatch.setattr(pipeline, "chat_json", fake_chat_json)
    monkeypatch.setattr(compliance, "chat_json", fake_chat_json)
    monkeypatch.setattr(key_facts, "chat_json", fake_chat_json)


@pytest.fixture
def fake_llm(monkeypatch):
    calls = []
    install_fake_llm(monkeypatch, calls)
    return calls


def wait_for(client, job_id, timeout=10):
    deadline = time.time() + timeout
    while time.time() < deadline:
        job = client.get(f"/jobs/{job_id}").json()
        if job["status"] in ("completed", "failed"):
            return job
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def get_row(client, contract_id):
    return next(c for c in client.get("/contracts").json() if c["_id"] == contract_id)


def test_extraction_then_compliance(client, fake_llm):
    signup(client)
    c = create_contract(client)

    assert client.post(f"/contract/{c['_id']}/compliance-check").status_code == 409  # clauses first

    job = wait_for(client, client.post(f"/contract/{c['_id']}/extract-clauses").json()["job_id"])
    assert job["status"] == "completed", job
    assert [cl["clause_id"] for cl in job["result"]["clauses"]] == ["c1", "c2"]
    row = get_row(client, c["_id"])
    assert row["extraction"]["status"] == "done" and len(row["clauses"]) == 2

    job = wait_for(client, client.post(f"/contract/{c['_id']}/compliance-check", json={"policy_ids": None}).json()["job_id"])
    assert job["status"] == "completed", job
    findings = job["result"]["findings"]
    assert len(findings) == 1  # the made-up rule r999 and clause c99 are left out
    f = findings[0]
    assert f["finding_id"] == "f1" and f["source"] == "compliance_agent"
    assert f["affected_clauses"] == [{"clause_id": "c1", "heading": "Paiement", "excerpt": "120 jours"}]
    assert f["policy_violations"][0]["policy_name"] == "Derham built-in checks"  # the rule it broke
    assert f["legal_basis"][0]["citation"].startswith("Monetary and Banking Law (Law 23-09)")
    metrics = job["result"]["metrics"]
    assert metrics["total_findings"] == 1 and metrics["high_count"] == 1 and metrics["rules_checked"] == 1
    assert metrics["clause_checks"]["c1"][0]["status"] == "non_compliant"  # every verdict, for the clause view

    row = get_row(client, c["_id"])
    assert row["compliance"]["status"] == "done" and row["compliance_score"] == 0.0  # its only rule failed
    assert client.get("/contracts/stats").json()["untreatedContracts"] == 0


def test_llm_failure_marks_processing_failed_and_retry_recovers(client, monkeypatch):
    signup(client)
    c = create_contract(client)

    async def broken(messages, schema, **kwargs):
        raise LLMError("The AI service is unreachable (ConnectError)")

    monkeypatch.setattr(pipeline, "chat_json", broken)
    job = wait_for(client, client.post(f"/contract/{c['_id']}/extract-clauses").json()["job_id"])
    assert job["status"] == "failed" and "unreachable" in job["error"]
    row = get_row(client, c["_id"])
    assert row["status"] == "processing_failed"
    assert row["extraction"] == {**row["extraction"], "status": "failed", "error": job["error"]}

    async def ok(messages, schema, **kwargs):
        return schema.model_validate(CLAUSES)

    monkeypatch.setattr(pipeline, "chat_json", ok)
    job = wait_for(client, client.post(f"/contract/{c['_id']}/retry").json()["job_id"])
    assert job["status"] == "completed"
    row = get_row(client, c["_id"])
    assert row["status"] == "draft" and row["extraction"]["status"] == "done"


def test_one_job_per_contract(client, monkeypatch):
    signup(client)
    c = create_contract(client)

    async def slow(messages, schema, **kwargs):
        import asyncio
        await asyncio.sleep(0.5)
        return schema.model_validate(CLAUSES)

    monkeypatch.setattr(pipeline, "chat_json", slow)
    first = client.post(f"/contract/{c['_id']}/extract-clauses")
    assert first.status_code == 202
    assert client.post(f"/contract/{c['_id']}/extract-clauses").status_code == 409
    wait_for(client, first.json()["job_id"])


def test_stream_ends_with_completed(client, fake_llm):
    signup(client)
    c = create_contract(client)
    job_id = client.post(f"/contract/{c['_id']}/extract-clauses").json()["job_id"]
    events = []
    with client.stream("GET", f"/jobs/{job_id}/stream") as res:
        assert res.headers["content-type"].startswith("text/event-stream")
        for line in res.iter_lines():
            if line.startswith("data:"):
                events.append(json.loads(line[5:]))
    assert events[-1]["status"] == "completed" and events[-1]["result"]["clauses"]


def test_jobs_of_other_orgs_are_hidden(client, fake_llm):
    signup(client)
    c = create_contract(client)
    job_id = client.post(f"/contract/{c['_id']}/extract-clauses").json()["job_id"]
    wait_for(client, job_id)
    client.post("/auth/logout")
    signup(client, "spy@other.dz", org="Other")
    assert client.get(f"/jobs/{job_id}").status_code == 404
    assert client.get(f"/jobs/{job_id}/stream").status_code == 404
    assert client.post(f"/contract/{c['_id']}/extract-clauses").status_code == 404


def upload(client, name, data, content_type="application/octet-stream"):
    return client.post("/contract/upload", files={"file": (name, data, content_type)}, data={"category": "supply"})


def test_upload_txt_and_docx(client):
    signup(client)
    res = upload(client, "deal.txt", "Article 1 : prix en DZD".encode())
    assert res.status_code == 201 and res.json()["content"] == "Article 1 : prix en DZD"
    assert res.json()["file_name"] == "deal.txt"

    doc = Document()
    doc.add_paragraph("Article 1 – Objet")
    doc.add_paragraph("الطرف الأول")
    buf = io.BytesIO()
    doc.save(buf)
    res = upload(client, "deal.docx", buf.getvalue())
    assert res.status_code == 201
    assert "الطرف الأول" in res.json()["content"]  # Arabic survives


def test_upload_rejects_bad_files(client):
    signup(client)
    assert upload(client, "virus.exe", b"MZ").status_code == 415
    assert upload(client, "empty.txt", b"").status_code == 422


def test_scanned_upload_runs_ocr_in_the_job(client, fake_llm, monkeypatch):
    signup(client)

    async def fake_ocr(file_name, data):
        assert data == b"\x89PNG fake"
        return "Article 1 : Paiement à 60 jours"

    monkeypatch.setattr(pipeline, "ocr", fake_ocr)
    res = upload(client, "scan.png", b"\x89PNG fake", "image/png")
    assert res.status_code == 201 and res.json()["content"] == ""
    job = wait_for(client, client.post(f"/contract/{res.json()['_id']}/extract-clauses").json()["job_id"])
    assert job["status"] == "completed"
    assert get_row(client, res.json()["_id"])["content"] == "Article 1 : Paiement à 60 jours"


def test_split_by_starts_keeps_text_verbatim():
    content = "CONTRAT\n\nArticle 1\nLe prix.\n\nArticle 2\nالثمن"
    starts = [pipeline.ClauseStart(start_line=n, heading=f"A{n}") for n in (6, 3, 3, 99)]
    clauses = pipeline.split_by_starts(content, starts)
    assert [(c["clause_id"], c["heading"], c["text"]) for c in clauses] == [
        ("c1", "Preamble", "CONTRAT"),
        ("c2", "A3", "Article 1\nLe prix."),
        ("c3", "A6", "Article 2\nالثمن"),
    ]
    assert pipeline.numbered("a\nb").splitlines() == ["L1: a", "L2: b"]


def test_ocr_runs_pages_in_parallel_and_keeps_order(monkeypatch):
    from app.modules.contracts import files

    running = peak = 0

    async def fake_chat(messages):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        page = messages[0]["content"][0]["image_url"]["url"][-4:]
        await asyncio.sleep(0.05 if page == "AAAA" else 0.01)
        running -= 1
        return page

    monkeypatch.setattr(files, "_page_images", lambda name, data: [b"\x00\x00\x00", b"\x01\x01\x01"] * 3)
    monkeypatch.setattr(files, "chat", fake_chat)
    out = asyncio.run(files.ocr("scan.pdf", b"%PDF"))
    assert out.split("\n\n") == ["AAAA", "AQEB"] * 3  # page order, even when later pages finish first
    assert peak == files.OCR_CONCURRENCY



async def _file_row(contract_id):
    conn = await asyncpg.connect(ADMIN_DSN.rsplit("/", 1)[0] + f"/{TEST_DB}")
    try:
        return await conn.fetchrow("SELECT * FROM contract_files WHERE contract_id = $1", uuid.UUID(contract_id))
    finally:
        await conn.close()


def test_upload_stores_original_in_rustfs_and_delete_removes_it(client):
    signup(client)
    original = "Article 1 : prix en DZD".encode()
    c = upload(client, "deal.txt", original).json()

    row = asyncio.run(_file_row(c["_id"]))
    assert row["needs_ocr"] is False and row["size_bytes"] == len(original)
    assert row["storage_key"].endswith(".txt") and c["_id"] in row["storage_key"]
    # On the app's own loop (the key store shares its database connections).
    assert client.portal.call(storage.get_file, row["storage_key"]) == original
    stored = client.portal.call(storage.get_stored, row["storage_key"])
    assert stored.startswith(b"DRHMENC1") and original not in stored  # encrypted at rest

    client.delete(f"/contract/{c['_id']}")
    with pytest.raises(AppError):
        client.portal.call(storage.get_file, row["storage_key"])
