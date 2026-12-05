"""Object storage for uploaded files: RustFS (S3-compatible), configured from .env."""

import asyncio

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import settings
from app.core.errors import AppError

_client = boto3.client(
    "s3",
    endpoint_url=settings.s3_endpoint_url,
    aws_access_key_id=settings.s3_access_key,
    aws_secret_access_key=settings.s3_secret_key,
    region_name="us-east-1",
    config=Config(signature_version="s3v4", s3={"addressing_style": "path"}, retries={"max_attempts": 3}),
)
_bucket_ready = False


def _unavailable(exc: Exception) -> AppError:
    return AppError(503, f"File storage is unavailable ({type(exc).__name__}). Try again in a moment.")


def _ensure_bucket() -> None:
    global _bucket_ready
    if _bucket_ready:
        return
    try:
        _client.head_bucket(Bucket=settings.s3_bucket)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") not in ("404", "NoSuchBucket", "NotFound"):
            raise
        _client.create_bucket(Bucket=settings.s3_bucket)
    _bucket_ready = True


def _put(key: str, data: bytes, content_type: str) -> None:
    _ensure_bucket()
    _client.put_object(Bucket=settings.s3_bucket, Key=key, Body=data, ContentType=content_type)


async def put_file(key: str, data: bytes, content_type: str) -> None:
    """An organisation's file is stored encrypted with its own key (core/crypto.seal_object)."""
    from app.core.crypto import seal_object

    sealed = await seal_object(key, data)
    try:
        await asyncio.to_thread(_put, key, sealed, content_type)
    except (BotoCoreError, ClientError) as exc:
        raise _unavailable(exc) from exc


async def get_file(key: str) -> bytes:
    try:
        obj = await asyncio.to_thread(_client.get_object, Bucket=settings.s3_bucket, Key=key)
        blob = await asyncio.to_thread(obj["Body"].read)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") in ("NoSuchKey", "404", "NotFound"):
            raise AppError(404, "File not found") from exc
        raise _unavailable(exc) from exc
    except BotoCoreError as exc:
        raise _unavailable(exc) from exc
    from app.core.crypto import open_object

    return await open_object(key, blob)


async def get_stored(key: str) -> bytes:
    """The object exactly as stored (sealed or not): for the encryption migration and its checks."""
    obj = await asyncio.to_thread(_client.get_object, Bucket=settings.s3_bucket, Key=key)
    return await asyncio.to_thread(obj["Body"].read)


def list_keys(prefix: str = "") -> list[str]:
    """Every stored object's key under a prefix (the encryption migration walks them)."""
    _ensure_bucket()
    keys: list[str] = []
    for page in _client.get_paginator("list_objects_v2").paginate(Bucket=settings.s3_bucket, Prefix=prefix):
        keys += [o["Key"] for o in page.get("Contents", [])]
    return keys


async def delete_file(key: str) -> None:
    """Best effort: a leftover object is harmless, a failed contract delete is not. Its key goes with it."""
    from app.core.crypto import forget_object

    try:
        await asyncio.to_thread(_client.delete_object, Bucket=settings.s3_bucket, Key=key)
        await forget_object(key)
    except (BotoCoreError, ClientError):
        pass
