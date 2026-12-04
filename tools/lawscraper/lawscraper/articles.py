"""Split a legal text into articles, keep the heading path and the amendment footnotes.

French is the reliable parse: "Art. 54. (Modifié) - ...", "Art. 324 bis 1. (Nouveau) - ...",
"Article 1er. — ...". Lines opening with « are quoted text inside an amending law
(« Art. 54. — new wording ») and stay inside the article that quotes them.

Consolidated codes put amendment history in page footnotes below a "____" rule:
"(1) Modifié par la loi n° 05-10 du 20 juin 2005 (JO n° 44, p. 17). Rédigé en vertu de ... comme suit : « old text »".
Those are attached to the article whose text carries the "(1)" marker on that page.

Arabic is best effort: "المادة 54 :", "المادة 72 مكرر :", "المادة الأولى :".
"""
import re

from .meta import AR_TYPE_NUM, FR_TYPE_NUM, parse_title

SUFFIX = r"(?:\s+(?:bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies)(?:\s*\d+)?)?"
FR_ART = re.compile(
    r"^Art(?:icle|\.)?\.?\s*(1er|1°|ler|Ier|premier|\d+" + SUFFIX + r")\s*\.?\s*"
    r"(\((?:[^()]{1,40})\))?\s*(?:[-–—:.]\s*)?(.*)$")
AR_ART = re.compile(r"^(?:ال)?مادة\s*(الأولى|\d+)\s*((?:مكرر|مكررة)\s*\d*)?\s*[:：.-]?\s*(.*)$")
FR_HEADING = re.compile(r"^(LIVRE|Livre|TITRE|Titre|CHAPITRE|Chapitre|SECTION|Section|Sous-section|SOUS-SECTION)\b\s*(.*)$")
AR_HEADING = re.compile(r"^(الكتاب|الباب|الفصل|القسم|الفرع)\b\s*(.*)$")
LEVEL = {"livre": 0, "الكتاب": 0, "titre": 1, "الباب": 1, "chapitre": 2, "الفصل": 2,
         "section": 3, "القسم": 3, "sous-section": 4, "الفرع": 4}
FOOTNOTE_RULE = re.compile(r"^_{5,}$")
FOOTNOTE_START = re.compile(r"^\((\d{1,2})\)\s*(.*)$")
MARKER = re.compile(r"\((\d{1,2})\)")
PAGE_NUMBER = re.compile(r"^-?\s*\d{1,4}\s*-?$")


def _status(marker: str | None) -> str:
    m = (marker or "").lower()
    if "abrog" in m or "ملغ" in m:
        return "abrogated"
    if "nouveau" in m or "ajout" in m or "جديد" in m:
        return "new"
    if "modifi" in m or "complét" in m or "معدل" in m or "متمم" in m:
        return "modified"
    return "original"


def _split_page(page: str) -> tuple[list[str], dict[str, str]]:
    """Return body lines and {footnote number: text} for one page."""
    lines = [l for l in page.split("\n")]
    body, notes, in_notes, current = [], {}, False, None
    for line in lines:
        if FOOTNOTE_RULE.match(line):
            in_notes = True
            continue
        if not in_notes:
            body.append(line)
            continue
        m = FOOTNOTE_START.match(line)
        if m:
            current = m.group(1)
            notes[current] = m.group(2)
        elif current and line and not PAGE_NUMBER.match(line):
            notes[current] += " " + line
    return body, notes


def _part_title(body: list[str], lang: str) -> str | None:
    """Compilations (e.g. the SGG's Code civil PDF) append other texts, each starting at the top of
    a page with its title: "Loi n° 84-11 du 09 juin 1984 portant code de la famille, ...".
    Return that title if this page opens a new text."""
    title_rx = FR_TYPE_NUM if lang == "fr" else AR_TYPE_NUM
    lines = [l for l in body if l and not PAGE_NUMBER.match(l)]
    if not lines or "...." in lines[0] or "…" in lines[0]:
        return None
    m = title_rx.match(lines[0])
    if not m or m.start() != 0:
        return None
    title = []
    for l in lines[:4]:
        if l.startswith(("Le ", "Vu ", "-", "Sur ", "إن ", "بناء")):
            break
        title.append(l)
    return " ".join(title)


AR_MARKER = re.compile(r"^[\s:：]*[()]?\s*(معدلة|معدل|جديدة|جديد|ملغاة|ملغى|متممة|محدثة)\s*[()]?\s*[:：]?\s*")
CITED = re.compile(r"((?:^|\s)[وب]?(?:Vu|vu|de|par|à|l['’]|la|le|du|et|بمقتضى|بناء على|على|في|المتضمن|المتعلق|المعدل)\s*"
                   r"|[\u0621-\u064a])$")  # last alternative: an attached Arabic prefix (و، ب، ل) as in "والقانون"
# the formula that ends a text's preamble: the next "Article 1er" starts a new text
ENACTING = re.compile(r"(teneur suit|D[ée]cr[eè]te(?:nt)?|Arr[eê]te(?:nt)?|Promulgue\b.{0,60}|"
                      r"الآتي نصه|(?:يرسم|يقرر|يقرّر|يقرران|يقررون)\s+ما\s+(?:يأتي|يلي))\s*[:：]?\s*$")
PREAMBLE = re.compile(r"\b(Le Président|Le Chef du Gouvernement|Vu la|Vu l|إن رئيس|بناء على|إن المجلس)")


def _cut_embedded_title(lines: list[str], lang: str) -> tuple[int, str] | None:
    """When numbering restarts at article 1, the previous article has swallowed the next text's
    title and preamble. Find the last law title in its tail; return (line index, title)."""
    title_rx = FR_TYPE_NUM if lang == "fr" else AR_TYPE_NUM
    start = max(0, len(lines) - 60)
    joined, starts = "", []
    for l in lines[start:]:
        starts.append(len(joined))
        joined += l + " "
    # skip laws merely cited in a preamble or in running text ("Vu l'ordonnance n° ...", "بمقتضى الأمر رقم ...")
    hits = [h for h in title_rx.finditer(joined)
            if not CITED.search(joined[max(0, h.start() - 30):h.start()])]
    if not hits:
        return None
    pos = hits[-1].start()
    idx = start + max(i for i, st in enumerate(starts) if st <= pos)
    title = joined[pos:pos + 300]
    cut = PREAMBLE.search(title)
    return idx, (title[:cut.start()] if cut else title).strip()


def _as_int(num: str) -> int:
    m = re.match(r"\d+", num)
    return int(m.group()) if m else (1 if num.startswith("1er") else 0)


def parse_articles(pages: list[str], lang: str) -> list[dict]:
    art_rx, head_rx = (FR_ART, FR_HEADING) if lang == "fr" else (AR_ART, AR_HEADING)
    headings: list[str | None] = [None] * 5
    articles: list[dict] = []
    cur = None
    pending_heading = None  # heading label waiting for its title on the next line
    part = {"title": None, "key": None}
    last_heading = None  # level of the heading on the previous line, for wrapped heading titles

    for pno, page in enumerate(pages, 1):
        body, notes = _split_page(page)
        new_part = _part_title(body, lang) if pno > 1 else None
        if new_part:
            if articles:  # first title on page 1..n before any article is the document's own title
                part = {"title": new_part, "key": parse_title(new_part, lang)["text_key"]}
                headings = [None] * 5
                cur, pending_heading = None, None  # preamble ("Vu ...") belongs to no article
        for line in body:
            if not line or PAGE_NUMBER.match(line):
                continue
            h = head_rx.match(line)
            if h and len(line) < 160 and not line.endswith((",", ";")):
                level = LEVEL[h.group(1).lower() if lang == "fr" else h.group(1)]
                headings[level] = line
                for i in range(level + 1, 5):
                    headings[i] = None
                pending_heading = level if len(h.group(2)) < 8 else None
                last_heading = level
                continue
            line_notes = [n for n in MARKER.findall(line) if n in notes]
            if line_notes:
                line = MARKER.sub(lambda x: "" if x.group(1) in notes else x.group(0), line).strip()
            m = None if line.startswith(("«", '"')) else art_rx.match(line)
            if pending_heading is not None and not m and len(line) < 100:
                headings[pending_heading] += " – " + line
                last_heading = pending_heading
                pending_heading = None
                continue
            if (last_heading is not None and not m and lang == "fr" and len(line) < 100
                    and line.isupper()):  # heading title wrapped onto a second line
                headings[last_heading] += " " + line
                continue
            pending_heading = None
            last_heading = None
            if m:
                if lang == "fr":
                    num, marker, rest = m.group(1), m.group(2), m.group(3)
                    num = "1er" if num in ("premier", "1°", "ler", "Ier") else re.sub(r"\s+", " ", num)
                else:
                    num = "1" if m.group(1) == "الأولى" else m.group(1)
                    if m.group(2):
                        num += " " + re.sub(r"\s+", " ", m.group(2)).strip()
                    marker, rest = None, m.group(3)
                    # legacy PDFs emit the marker mirrored: ": )معدلة (" instead of "(معدلة):"
                    pm = re.match(r"^[\s:：]*[()]?\s*(معدلة|معدل|جديدة|جديد|ملغاة|ملغى|متممة|محدثة)\s*[()]?\s*[:：]?\s*(.*)$", rest)
                    if pm:
                        marker, rest = f"({pm.group(1)})", pm.group(2)
                rest = rest.lstrip(":： ") if lang == "ar" else rest
                enacted = cur is not None and any(ENACTING.search(l) for l in cur["lines"][-2:])
                if cur is not None and _as_int(num) == 1 and (_as_int(cur["num"]) > 20 or enacted):
                    found = _cut_embedded_title(cur["lines"], lang)
                    if found:
                        idx, title = found
                        cur["lines"] = cur["lines"][:idx]
                        part = {"title": title, "key": parse_title(title, lang)["text_key"]}
                        headings = [None] * 5
                    elif lang == "ar" or enacted:  # title unreadable or undated: still keep the texts apart
                        part = {"title": "(embedded text, title not recovered)", "key": None}
                        headings = [None] * 5
                cur = {"num": num, "marker": marker, "status": _status(marker), "part": part,
                       "heading_path": " > ".join(x for x in headings if x),
                       "lines": [rest.lstrip("-–— ").strip()] if rest.strip(" -–—") else [],
                       "page": pno, "notes": []}
                articles.append(cur)
            elif cur is not None:
                cur["lines"].append(line)
            else:
                continue
            for n in line_notes:
                cur["notes"].append(notes[n].strip())
    out = []
    for seq, a in enumerate(articles):
        if lang == "ar" and a["lines"]:
            mb = re.match(r"^[\s:：]*(مكرر|مكررة)\s*(\d*)\s*[:：]?\s*", a["lines"][0])
            if mb and "مكرر" not in a["num"]:  # "مكرر" pushed to the next line by the PDF
                a["num"] = f"{a['num']} مكرر {mb.group(2)}".strip()
                a["lines"][0] = a["lines"][0][mb.end():]
        if lang == "ar" and a["marker"] is None and a["lines"]:
            pm = AR_MARKER.match(a["lines"][0])
            if pm:
                a["marker"] = f"({pm.group(1)})"
                a["status"] = _status(a["marker"])
                a["lines"][0] = a["lines"][0][pm.end():]
        text = " ".join(a["lines"])
        if lang == "ar":
            text = text.lstrip(":：() ")
            text = re.sub(r"\)\s*\d{1,2}\s*\(", "", text).lstrip(":： ")  # mirrored footnote refs ")1 ("
        text = re.sub(r"\s+([,.;:)])", r"\1", re.sub(r"\s+", " ", text)).strip()
        if re.fullmatch(r"\(?(Abrogé|Abrogée|ملغاة|ملغى)\)?\.?", text):
            a["status"] = "abrogated"
        out.append({"seq": seq, "num": a["num"], "marker": a["marker"], "status": a["status"],
                    "heading_path": a["heading_path"], "text": text,
                    "footnotes": list(dict.fromkeys(a["notes"])), "page": a["page"],
                    "part_title": a["part"]["title"], "part_key": a["part"]["key"]})
    return out


def keep_own_text(arts: list[dict], key: str | None) -> tuple[list[dict], int]:
    """Portal PDFs of single texts are cut out of Journal officiel pages, so they can start with the end
    of the previous text and end with the start of the next one. Keep the document's own articles;
    returns (articles, number dropped)."""
    if not key or not any(a["part_title"] for a in arts):
        return arts, 0
    # a key read from a garbled Arabic title ("loi:٣٢-٠١") identifies nothing
    known = lambda k: bool(k and re.fullmatch(r"[a-z_]+:[0-9]{2}-[0-9]{1,4}", k))
    if any(a["part_key"] == key for a in arts):  # its own title was found mid-document
        own = [a for a in arts if a["part_key"] == key]
    elif not any(known(a["part_key"]) for a in arts):
        return arts, 0
    else:  # its title was the page-1 heading, or was not recovered: drop the other texts identified
        own = [a for a in arts if not (known(a["part_key"]) and a["part_key"] != key)]
        lead = [a for a in own if not a["part_title"]]
        if lead and _as_int(lead[0]["num"]) != 1 and any(_as_int(a["num"]) == 1 for a in own[len(lead):]):
            own = own[len(lead):]  # the tail of the previous text, before our article 1
    out = [dict(a, seq=i, part_title=None, part_key=None) for i, a in enumerate(own)]
    return out, len(arts) - len(out)
