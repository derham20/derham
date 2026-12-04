"""PDF -> normalized page texts.

Arabic PDFs on the portal (Word -> Acrobat Distiller, ~2007) have two font-encoding defects:
  * the kaf glyph's ToUnicode entry points at U+0622 (alef madda) instead of kaf, so "كان"
    comes out as "آان". In those files every genuine letter is a presentation form (U+FExx),
    so a *base* U+0622 can only be the broken kaf. Genuine alef madda arrives as U+FE81/FE82
    or inside the lam-alef ligatures and is left alone.
  * the justification (kashida) glyph maps to U+0467 (Cyrillic little yus). It is dropped.
Then NFKC folds presentation forms to base letters and bidi control marks are stripped.
"""
import re
import unicodedata

import pymupdf

BIDI_AND_TATWEEL = re.compile("[‎‏‪-‮⁦-⁩ـ]")
MIN_CHARS_PER_PAGE = 80  # below this the PDF is a scan and needs OCR


def _presentation_ratio(text: str) -> float:
    arabic = sum(1 for c in text if "؀" <= c <= "ۿ" or "ﭐ" <= c <= "﻿")
    pres = sum(1 for c in text if "ﭐ" <= c <= "﻿")
    return pres / arabic if arabic else 0.0


def normalize(text: str, broken_kaf: bool = False) -> str:
    if broken_kaf:
        text = text.replace("آ", "ك")
    text = text.replace("ѧ", "")
    text = unicodedata.normalize("NFKC", text)
    text = BIDI_AND_TATWEEL.sub("", text)
    text = re.sub(r"[ \t ]+", " ", text)
    return "\n".join(line.strip() for line in text.split("\n"))


def extract_pdf(path, lang: str) -> dict:
    with pymupdf.open(path) as doc:
        raw_pages = [p.get_text() for p in doc]
    raw_all = "".join(raw_pages)
    chars = sum(len(p.strip()) for p in raw_pages)
    needs_ocr = chars / max(1, len(raw_pages)) < MIN_CHARS_PER_PAGE
    broken_kaf = lang == "ar" and "آ" in raw_all and _presentation_ratio(raw_all) > 0.5
    pages = [normalize(p, broken_kaf) for p in raw_pages]
    # Some Arabic JO PDFs (~2000s) embed a font without Unicode mapping: every Arabic glyph comes
    # out as a Latin character ("...œU?L«" for "المادة"). Plenty of text, none of it usable.
    letters = [c for c in raw_all if c.isalpha()]
    arabic_share = sum(1 for c in letters if "\u0600" <= c <= "\u06ff" or "\ufb50" <= c <= "\ufeff") / max(1, len(letters))
    if lang == "ar" and not needs_ocr and arabic_share < 0.3:
        needs_ocr = True
        quality = "unmapped_font"
    elif needs_ocr:
        quality = "scanned"
    elif lang == "ar" and _presentation_ratio(raw_all) > 0.5:
        quality = "legacy_arabic_font"  # repaired, but word breaks may remain
    else:
        quality = "ok"
    return {"pages": pages, "n_pages": len(pages), "chars": chars, "needs_ocr": needs_ocr,
            "broken_kaf_repaired": broken_kaf, "quality": quality}
