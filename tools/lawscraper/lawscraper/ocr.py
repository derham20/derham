"""OCR for scanned PDFs and Arabic PDFs whose font has no Unicode mapping.

Pages are rendered with PyMuPDF and read by the tesseract CLI (fra / ara models), one page per
worker. Each tesseract runs single-threaded so 16 pages can be read at once without oversubscribing.
"""
import os
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pymupdf

from .extract import normalize

TESS_LANG = {"fr": "fra", "ar": "ara"}
WORKERS = max(1, (os.cpu_count() or 4))


def _ocr_page(png: Path, lang: str) -> str:
    env = dict(os.environ, OMP_THREAD_LIMIT="1")
    r = subprocess.run(["tesseract", str(png), "stdout", "-l", TESS_LANG[lang], "--psm", "3"],
                       capture_output=True, text=True, env=env, timeout=600)
    return r.stdout


def ocr_pdf(path, lang: str, dpi: int = 300, pages: list[int] | None = None) -> list[str]:
    with tempfile.TemporaryDirectory(prefix="ocr-") as tmp, pymupdf.open(path) as doc:
        idx = pages if pages is not None else list(range(len(doc)))
        pngs = []
        for i in idx:
            png = Path(tmp) / f"p{i:04d}.png"
            doc[i].get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY).save(png)
            pngs.append(png)
        with ThreadPoolExecutor(WORKERS) as pool:
            texts = list(pool.map(lambda p: _ocr_page(p, lang), pngs))
    return [normalize(t) for t in texts]
