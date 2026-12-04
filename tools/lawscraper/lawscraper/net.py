"""Polite HTTP client: one request every CRAWL_DELAY seconds, resumable PDF downloads.

The portal drops connections partway through large PDFs, so downloads resume with
HTTP Range requests until the byte count matches the advertised size.
"""
import hashlib
import time
from pathlib import Path

import requests

from .config import CRAWL_DELAY, USER_AGENT


class IncompleteDownload(Exception):
    pass


class PoliteClient:
    def __init__(self, delay: float = CRAWL_DELAY):
        self.delay = delay
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        self._last = 0.0

    def _wait(self):
        elapsed = time.monotonic() - self._last
        if elapsed < self.delay:
            time.sleep(self.delay - elapsed)
        self._last = time.monotonic()

    def get_html(self, url: str) -> str:
        self._wait()
        r = self.session.get(url, timeout=60)
        r.raise_for_status()
        r.encoding = r.encoding or r.apparent_encoding
        return r.text

    def download(self, url: str, dest: Path, max_attempts: int = 15) -> tuple[int, str]:
        """Download url to dest, resuming after dropped connections. Returns (bytes, sha256)."""
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_name(dest.name + ".part")
        total = None
        finished_stream = False
        for _ in range(max_attempts):
            have = part.stat().st_size if part.exists() else 0
            if total is not None and have >= total:
                break
            headers = {"Range": f"bytes={have}-"} if have else {}
            self._wait()
            try:
                with self.session.get(url, headers=headers, stream=True, timeout=(20, 90)) as r:
                    if r.status_code == 416:  # range starts at/after the end: already complete
                        break
                    if r.status_code == 206:
                        mode = "ab"
                        cr = r.headers.get("Content-Range", "")
                        if "/" in cr and cr.rsplit("/", 1)[1].isdigit():
                            total = int(cr.rsplit("/", 1)[1])
                    elif r.status_code == 200:
                        mode = "wb"  # fresh start (or server ignored Range)
                        if r.headers.get("Content-Length", "").isdigit():
                            total = int(r.headers["Content-Length"])
                    else:
                        r.raise_for_status()
                        raise IncompleteDownload(f"HTTP {r.status_code}")
                    with open(part, mode) as f:
                        for chunk in r.iter_content(64 * 1024):
                            f.write(chunk)
                    finished_stream = True
            except requests.HTTPError:
                raise
            except requests.RequestException:
                finished_stream = False
                continue  # connection dropped: resume from what we have
            if total is None and finished_stream:
                break  # no size advertised; a clean end of stream is the best signal we get
        have = part.stat().st_size if part.exists() else 0
        if have == 0 or (total is not None and have < total):
            raise IncompleteDownload(f"{url}: got {have} of {total} bytes")
        with open(part, "rb") as f:
            head = f.read(5)
        if head != b"%PDF-":
            part.unlink()
            raise IncompleteDownload(f"{url}: response is not a PDF")
        part.replace(dest)
        sha = hashlib.sha256(dest.read_bytes()).hexdigest()
        return have, sha
