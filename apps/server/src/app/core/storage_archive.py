"""Every uploaded file in object storage, out to a tar stream or back in from one: moves a setup between machines.

    python -m app.core.storage_archive export > files.tar
    python -m app.core.storage_archive import < files.tar

`make data-export` and `make data-import` run this in the server image, beside the database dump.
Each file keeps its key and content type (a PAX header), so the contracts that point at it find it again.
"""

import sys
import tarfile
from io import BytesIO
from typing import BinaryIO

from app.core.config import settings
from app.core.storage import _client, _ensure_bucket

CONTENT_TYPE = "derham.content_type"
DEFAULT_TYPE = "application/octet-stream"


def export_files(out: BinaryIO) -> int:
    _ensure_bucket()
    count = 0
    with tarfile.open(fileobj=out, mode="w|", format=tarfile.PAX_FORMAT) as tar:
        for page in _client.get_paginator("list_objects_v2").paginate(Bucket=settings.s3_bucket):
            for item in page.get("Contents", []):
                obj = _client.get_object(Bucket=settings.s3_bucket, Key=item["Key"])
                data = obj["Body"].read()
                info = tarfile.TarInfo(item["Key"])
                info.size = len(data)
                info.mtime = int(item["LastModified"].timestamp())
                info.pax_headers = {CONTENT_TYPE: obj.get("ContentType") or DEFAULT_TYPE}
                tar.addfile(info, BytesIO(data))
                count += 1
    return count


def import_files(inp: BinaryIO) -> int:
    _ensure_bucket()
    count = 0
    with tarfile.open(fileobj=inp, mode="r|") as tar:
        for member in tar:
            if not member.isfile():
                continue
            data = tar.extractfile(member).read()
            _client.put_object(Bucket=settings.s3_bucket, Key=member.name, Body=data,
                               ContentType=member.pax_headers.get(CONTENT_TYPE, DEFAULT_TYPE))
            count += 1
    return count


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "export":
        print(f"files: {export_files(sys.stdout.buffer)} exported", file=sys.stderr)
    elif action == "import":
        print(f"files: {import_files(sys.stdin.buffer)} imported", file=sys.stderr)
    else:
        sys.exit("Usage: python -m app.core.storage_archive export > files.tar | import < files.tar")
