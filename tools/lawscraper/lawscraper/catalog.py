"""Build the catalog of legal texts listed on droit.mjustice.gov.dz.

Only follows links the site's own menu points to (pages under /ar/content/ and /fr/content/),
never crawls blindly. Each PDF link becomes one catalog entry with its role taken from the
page markup:
  div.vertical-line            -> the base text (e.g. "Ordonnance n° 75-59 ... code de commerce")
  label + div.vertical-line-sub -> texts attached to it; the label says how
                                   ("Modifiée et complétée par" = amends, "Textes d'application" = implements)
"""
import html
import re
from urllib.parse import urljoin, urlsplit, urlunsplit, quote, unquote

from bs4 import BeautifulSoup, NavigableString, Tag

from .config import HOST_ALIASES
from .meta import parse_title

BULLETS = " \t\n •–—-−·"


def canon_url(url: str, base: str) -> str:
    """Absolute, https, canonical host, consistently percent-encoded path."""
    u = urlsplit(urljoin(base, html.unescape(url.strip())))
    host = HOST_ALIASES.get(u.netloc, u.netloc)
    path = quote(unquote(u.path), safe="/%-._~")
    return urlunsplit(("https" if host.endswith(".dz") else u.scheme, host, path, u.query, ""))


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(text)).strip(BULLETS + " ")


def relation_from_label(label: str) -> str:
    l = label.lower()
    if any(k in l for k in ("modifi", "complét", "abrog", "المعدل", "معدل", "المتمم", "متمم", "تعديل")):
        return "amends"
    if any(k in l for k in ("application", "تطبيق", "التطبيقية", "تنظيمية")):
        return "implements"
    if any(k in l for k in ("rectific", "استدراك")):
        return "corrigendum"
    return "related"


def menu_pages(home_html: str, home_url: str, lang: str) -> list[tuple[str, str]]:
    soup = BeautifulSoup(home_html, "html.parser")
    pages, seen = [], set()
    for a in soup.find_all("a", href=True):
        url = canon_url(a["href"], home_url)
        u = urlsplit(url)
        if u.netloc != "droit.mjustice.gov.dz" or not unquote(u.path).startswith(f"/{lang}/content/"):
            continue
        if url not in seen:
            seen.add(url)
            pages.append((url, clean(a.get_text())))
    return pages


def _content_root(soup: BeautifulSoup) -> Tag:
    return (soup.select_one("div.region-content") or soup.select_one("#block-system-main")
            or soup.body or soup)


def entries_from_page(page_html: str, page_url: str, lang: str) -> list[dict]:
    soup = BeautifulSoup(page_html, "html.parser")
    root = _content_root(soup)
    page_title = clean(soup.title.get_text()) if soup.title else ""
    section, base_key, base_title, label = None, None, None, None
    out = []
    for el in root.descendants:
        if not isinstance(el, Tag):
            continue
        if el.name in ("h1", "h2", "h3", "h4") or (el.name == "dt"):
            t = clean(el.get_text())
            if t:
                section, base_key, base_title, label = t, None, None, None
            continue
        # a coloured label paragraph such as "Modifiée et complétée par :" / "Textes d'application"
        if el.name == "p" and not el.find("a"):
            t = clean(el.get_text())
            if t and len(t) < 80:
                label = t
            continue
        if el.name != "a" or not el.get("href"):
            continue
        url = canon_url(el["href"], page_url)
        if not urlsplit(url).path.lower().endswith(".pdf"):
            continue
        # title: link text, else the text of the enclosing paragraph/list item
        raw = el.get_text()
        title = clean(raw)
        if len(title) < 8:
            holder = el.find_parent(["p", "li", "div"])
            if holder:
                raw = holder.get_text()
                title = clean(raw)
        in_sub = el.find_parent("div", class_="vertical-line-sub") is not None
        in_base = el.find_parent("div", class_="vertical-line") is not None
        bullet = raw.lstrip(" \t\n ")[:1]
        meta = parse_title(title, lang)
        if in_base or (not in_sub and bullet == "•"):
            role, base_key, base_title, label = "base", meta["text_key"], title, None
        elif in_sub or (bullet in "–—-−" and bullet and base_key):
            role = relation_from_label(label or "")
        else:
            role = "standalone"
        if meta["multi_text"] and role != "base":
            role = "consolidated"
            # the title lists the amending laws ("la loi n° 83-01, la loi n° 88-14, ..."); the text
            # itself is the base code as amended, so it takes the base code's key
            meta.update(text_key=base_key, doc_type=None, number=None)
        out.append({
            "url": url, "lang": lang, "title": title, **meta,
            "role": role, "parent_key": None if role in ("base", "standalone") else base_key,
            "parent_title": None if role in ("base", "standalone") else base_title,
            "section": section, "source_page": page_url, "source_page_title": page_title,
        })
    return out
