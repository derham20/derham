"""Parse a legal text's title (French or Arabic) into type, number, date and Journal officiel reference.

The (type, number) pair becomes `text_key`, e.g. "ordonnance:75-58". It is the same in both
languages, which is how the Arabic and French versions of one text are linked.
"""
import re
import unicodedata

FR_TYPES = [
    ("loi organique", "loi_organique"),
    ("décret législatif", "decret_legislatif"),
    ("décret présidentiel", "decret_presidentiel"),
    ("décret exécutif", "decret_executif"),
    ("arrêté interministériel", "arrete_interministeriel"),
    ("ordonnance", "ordonnance"),
    ("arrêté", "arrete"),
    ("décret", "decret"),
    ("loi", "loi"),
]
AR_TYPES = [
    ("القانون العضوي", "loi_organique"), ("قانون عضوي", "loi_organique"),
    ("المرسوم التشريعي", "decret_legislatif"), ("مرسوم تشريعي", "decret_legislatif"),
    ("المرسوم الرئاسي", "decret_presidentiel"), ("مرسوم رئاسي", "decret_presidentiel"),
    ("المرسوم التنفيذي", "decret_executif"), ("مرسوم تنفيذي", "decret_executif"),
    ("القرار الوزاري المشترك", "arrete_interministeriel"), ("قرار وزاري مشترك", "arrete_interministeriel"),
    ("الأمر", "ordonnance"), ("أمر", "ordonnance"),
    ("القرار", "arrete"), ("قرار", "arrete"),
    ("المرسوم", "decret"), ("مرسوم", "decret"),
    ("القانون", "loi"), ("قانون", "loi"),
]

NUM = r"(\d{2,4})\s*-\s*(\d{1,4})"
FR_TYPE_NUM = re.compile(
    r"(?i)\b(" + "|".join(re.escape(t) for t, _ in FR_TYPES) + r")\s+(?:n\s*°\s*)?" + NUM)
AR_TYPE_NUM = re.compile(
    r"(" + "|".join(re.escape(t) for t, _ in AR_TYPES) + r")\s+(?:رقم\s*)?" + NUM)
ANY_NUM_FR = re.compile(r"n\s*°\s*" + NUM)
ANY_NUM_AR = re.compile(r"رقم\s*" + NUM)

FR_MONTHS = {m: i for i, m in enumerate(
    "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split(), 1)}
AR_MONTHS = {"يناير": 1, "فبراير": 2, "مارس": 3, "أبريل": 4, "ابريل": 4, "مايو": 5, "ماي": 5,
             "يونيو": 6, "يوليو": 7, "غشت": 8, "أوت": 8, "سبتمبر": 9, "أكتوبر": 10,
             "نوفمبر": 11, "ديسمبر": 12}
FR_DATE = re.compile(r"(?i)\b(\d{1,2})(?:er)?\s*(" + "|".join(FR_MONTHS) + r")\s*(\d{4})")
AR_DATE = re.compile(r"(\d{1,2})\s+(" + "|".join(AR_MONTHS) + r")\s+(?:سنة\s+)?(\d{4})")
FR_JO = re.compile(r"(?i)journal\s+officiel\s+n\s*°\s*(\d+)\D{0,25}?(\d{4})")
AR_JO = re.compile(r"(?:الجريدة\s+الرسمية|ج\.\s*ر)\s*(?:عدد|رقم)?\s*(\d+)(?:\D{0,20}?(\d{4}))?")


def _type_key(label: str, lang: str) -> str:
    table = FR_TYPES if lang == "fr" else AR_TYPES
    label = label.lower() if lang == "fr" else label
    return next(k for t, k in table if t == label)


def parse_title(title: str, lang: str) -> dict:
    title = re.sub("[\u0640\u200e\u200f\u202a-\u202e]", "", unicodedata.normalize("NFKC", title))
    out = {"doc_type": None, "number": None, "text_key": None, "sign_date": None,
           "jo_number": None, "jo_year": None, "multi_text": False}
    rx, any_num = (FR_TYPE_NUM, ANY_NUM_FR) if lang == "fr" else (AR_TYPE_NUM, ANY_NUM_AR)
    m = rx.search(title)
    if m:
        out["doc_type"] = _type_key(m.group(1), lang)
        out["number"] = f"{m.group(2)}-{m.group(3)}"
        out["text_key"] = f"{out['doc_type']}:{out['number']}"
    # A consolidated text's title is a list of the laws merged into it:
    # "La loi n° 83-01 ..., la loi n° 88-14 ..., la loi n° 89-01 ...". Two numbers is not enough:
    # "Décret exécutif n° 09-296 ... modifiant le décret exécutif n° 06-..." is an ordinary text.
    numbers = {f"{a}-{b}" for _, a, b in rx.findall(title)}
    out["multi_text"] = len(numbers) >= 3

    if lang == "fr":
        d = FR_DATE.search(title)
        if d:
            out["sign_date"] = f"{d.group(3)}-{FR_MONTHS[d.group(2).lower()]:02d}-{int(d.group(1)):02d}"
        j = FR_JO.search(title)
    else:
        d = AR_DATE.search(title)
        if d:
            out["sign_date"] = f"{d.group(3)}-{AR_MONTHS[d.group(2)]:02d}-{int(d.group(1)):02d}"
        j = AR_JO.search(title)
    if j:
        out["jo_number"] = int(j.group(1))
        out["jo_year"] = int(j.group(2)) if j.group(2) else None
    # Algerian text numbers start with the signature year ("05-10" = 10th law of 2005). Arabic
    # extraction/OCR often prints them reversed ("10-05"); the date tells which half is the year.
    if out["number"] and out["sign_date"]:
        a, b = out["number"].split("-")
        yy = out["sign_date"][2:4]
        if a != yy and b.zfill(2) == yy:
            out["number"] = f"{yy}-{a}"
            out["text_key"] = f"{out['doc_type']}:{out['number']}"
    if out["jo_year"] is None and out["sign_date"] and out["jo_number"]:
        out["jo_year"] = int(out["sign_date"][:4])
    return out
