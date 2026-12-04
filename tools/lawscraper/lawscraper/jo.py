"""Journal officiel (joradp.dz) adapter, for texts the Ministry of Justice portal does not host.

An issue PDF holds many texts. `slice_text` cuts out the one we want: from its title line in the
body (not the table of contents, whose lines end in dot leaders and a page number) to the title
line of the next text.
"""
import re

from .meta import AR_TYPE_NUM, FR_TYPE_NUM, parse_title

JO_URL = {
    "fr": "https://www.joradp.dz/FTP/jo-francais/{y}/F{y}{n:03d}.pdf",
    "ar": "https://www.joradp.dz/FTP/JO-ARABE/{y}/A{y}{n:03d}.pdf",
}
JO_DELAY = 5.0  # joradp.dz publishes no robots.txt; stay polite anyway
LEADERS = re.compile(r"\.{4,}|…{2,}")  # table-of-contents dot leaders
# Title line of any text in an issue: "Loi n° 18-05 du ...", "Décret exécutif n° 18-112 du ..."
FR_TITLE = re.compile(r"^(Loi organique|Loi|Ordonnance|Décret (?:législatif|présidentiel|exécutif)|"
                      r"Arrêté(?: interministériel)?|Décision)\s+n\s*°\s*\d{2,4}\s*-\s*\d{1,4}\s+du\b")
AR_TITLE = re.compile(r"^(قانون عضوي|قانون|أمر|مرسوم (?:تشريعي|رئاسي|تنفيذي)|قرار(?: وزاري مشترك)?)\s+رقم\s*\d{2,4}\s*-\s*\d{1,4}")


BODY_START = re.compile(r"Le Président de la République|Le Chef du Gouvernement|Le Premier ministre|"
                        r"إن رئيس الجمهورية|إن رئيس الحكومة|إن الوزير الأول")
AR_TITLE_LOOSE = re.compile(r"^(قانون عضوي|قانون|أمر|مرسوم (?:تشريعي|رئاسي|تنفيذي)|قرار(?: وزاري مشترك)?)\s+رقم")
AR_STOP = set("""قانون الأمر أمر مرسوم رقم مؤرخ المؤرخ الموافق عام سنة يتضمن يتعلق المتعلق والمتضمن والمتعلق الذي
يحدد يعدل يتمم المعدل والمتمم جمادى الأولى الثانية الاول الثاني ربيع رمضان شعبان شوال محرم صفر رجب القعده الحجه ذي
يناير فبراير مارس ابريل مايو يونيو يوليو غشت سبتمبر اكتوبر نوفمبر ديسمبر""".split())


def _ar_words(s: str) -> set[str]:
    s = re.sub("[إأآٱ]", "ا", s).replace("ى", "ي").replace("ة", "ه")
    s = re.sub("[\u064b-\u0652]", "", s)  # harakat (OCR adds stray shadda etc.)
    return {w for w in re.findall(r"[\u0621-\u064a]{3,}", s)} - AR_STOP


def _ar_fallback(pages: list[str], key: str, toc_pages: set[int]) -> tuple[int, int] | None:
    """OCR of two-column Arabic issues mangles title numbers ("23-2"). Take the subject words of the
    clean table-of-contents entry for `key` and find the body title block that shares them."""
    lines = [(p, l) for p, page in enumerate(pages) for l in page.split("\n")]
    subject = None
    for i, (p, l) in enumerate(lines):
        head = " ".join(x for _, x in lines[i:i + 2])
        if AR_TITLE.match(l) and parse_title(head, "ar")["text_key"] == key:
            m = re.search(r"\d{4}\s*[,،]?(.*)", head)
            subject = _ar_words(LEADERS.split(m.group(1) if m else head)[0])
            break
    if not subject:
        return None
    titles = [i for i, (p, l) in enumerate(lines) if p not in toc_pages and AR_TITLE_LOOSE.match(l)]
    scored = [(len(subject & _ar_words(" ".join(x for _, x in lines[i:i + 3]))), i) for i in titles]
    best = max(scored, default=(0, None))
    if best[0] < 2:
        return None
    start = best[1]
    end = next((j for j in titles if j > start + 2), len(lines))
    return start, end


def issue_url(lang: str, year: int, number: int) -> str:
    return JO_URL[lang].format(y=year, n=number)


def slice_text(pages: list[str], key: str, lang: str) -> list[str] | None:
    """Return the pages (trimmed) that hold the text `key` inside a JO issue, or None."""
    title_rx = FR_TITLE if lang == "fr" else AR_TITLE
    toc_pages = {p for p, page in enumerate(pages) if len(LEADERS.findall(page)) >= 3}
    # OCR noise between the type and its number: "Ordonnance :n° 97-02"
    lines = [(p, re.sub(r"\s*[:;]\s*(?=n\s*°\s*\d)", " ", l)) for p, page in enumerate(pages) for l in page.split("\n")]

    def is_title(i: int) -> str | None:
        p, l = lines[i]
        if not title_rx.match(l):
            return None
        head = " ".join(x for _, x in lines[i:i + 3])  # titles wrap; TOC leaders may sit on the next line
        if LEADERS.search(head):
            return None
        if p in toc_pages:  # the table of contents can share a page with the first text, and amending
            # texts print "(sans changement) ......" leaders: on such pages a body title must be
            # followed by its preamble
            after = " ".join(x for _, x in lines[i + 1:i + 16])
            if LEADERS.search(" ".join(x for _, x in lines[i:i + 6])) or not BODY_START.search(after):
                return None
        return head

    hits = [i for i in range(len(lines)) if (h := is_title(i)) and parse_title(h, lang)["text_key"] == key]
    # a short table of contents may escape the leader test: prefer the title followed by its preamble
    body = [i for i in hits if BODY_START.search(" ".join(x for _, x in lines[i + 1:i + 16]))]
    start = (body or hits or [None])[0]
    if start is not None:
        end = next((j for j in range(start + 1, len(lines)) if is_title(j)), len(lines))
    elif lang == "ar" and (found := _ar_fallback(pages, key, toc_pages)):
        start, end = found
    else:
        return None
    out: dict[int, list[str]] = {}
    for p, l in lines[start:end]:
        out.setdefault(p, []).append(l)
    return ["\n".join(v) for _, v in sorted(out.items())]
