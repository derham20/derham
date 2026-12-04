import tarfile
import uuid
from io import BytesIO

from app.core.config import settings
from app.core.storage import _client, _ensure_bucket
from app.core.storage_archive import CONTENT_TYPE, export_files, import_files


def test_files_survive_an_export_and_import():
    """make data-export / data-import: every file comes back with its key, bytes and content type."""
    _ensure_bucket()
    key = f"archive-test/{uuid.uuid4()}/contrat.pdf"
    body = b"%PDF-1.7 contrat de travail"
    _client.put_object(Bucket=settings.s3_bucket, Key=key, Body=body, ContentType="application/pdf")

    out = BytesIO()
    assert export_files(out) >= 1
    out.seek(0)
    with tarfile.open(fileobj=out, mode="r:") as tar:
        member = tar.getmember(key)
        assert member.pax_headers[CONTENT_TYPE] == "application/pdf"
        assert tar.extractfile(member).read() == body

    _client.delete_object(Bucket=settings.s3_bucket, Key=key)  # the other machine starts without it
    out.seek(0)
    assert import_files(out) >= 1
    try:
        obj = _client.get_object(Bucket=settings.s3_bucket, Key=key)
        assert obj["Body"].read() == body
        assert obj["ContentType"] == "application/pdf"
    finally:
        _client.delete_object(Bucket=settings.s3_bucket, Key=key)
