"""Citations a model writes, e.g. "[Civil Code art. 106; Law 90-11 arts. 12, 14]", mapped back to the exact
articles it was shown.

Labels name the law and the article ("Labour Relations Law art. 20"). Numbered sources ("[3]") get mixed up
with article numbers, so a model citing "[20]" for art. 20 linked the wrong text. A label can't be confused,
reads like a legal reference without the links, and only resolves to an article that was really in the prompt.
"""

import re

from app.modules.legal.service import LegalHit

BRACKET = re.compile(r"\[([^\[\]\n]{3,200})\]")
PIECE = re.compile(r"^(?P<law>.+?),?\s+(?:arts?\.?|articles?)\s*(?P<nums>[0-9].*)$", re.I)
NUM = re.compile(r"[0-9]+(?:\s*(?:bis|ter|quater|quinquies|sexies)(?:\s*[0-9]+)?)?", re.I)
LAW_NUMBER = re.compile(r"[0-9]{2}-[0-9]{1,4}")
PAREN = re.compile(r"\(([^)]+)\)")


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9؀-ۿ-]+", "", text.lower())


def short_name(law_name: str) -> str:
    """'Labour Relations Law (Law 90-11)' -> 'Labour Relations Law'; unique across the corpus."""
    return law_name.split(" (")[0].strip()


def label(hit: LegalHit) -> str:
    return f"{short_name(hit.law_name)} art. {hit.article_num}"


class CitationIndex:
    def __init__(self) -> None:
        self.hits: list[LegalHit] = []
        self._articles: dict[tuple[str, str], LegalHit] = {}
        self._aliases: dict[str, str] = {}

    def add(self, hit: LegalHit) -> str:
        """Remember `hit` as citable; returns its label. The French and Arabic copies share one label."""
        key = (hit.text_key, _norm(hit.article_num))
        if key not in self._articles:
            self._articles[key] = hit
            self.hits.append(hit)
        names = {hit.law_name, short_name(hit.law_name), *PAREN.findall(hit.law_name)}
        for name in names:
            self._aliases[_norm(name)] = hit.text_key
        return label(hit)

    def _law(self, text: str) -> str | None:
        wanted = _norm(text)
        if wanted in self._aliases:
            return self._aliases[wanted]
        close = {key for alias, key in self._aliases.items() if alias and (alias in wanted or wanted in alias)}
        if len(close) == 1:
            return close.pop()
        if m := LAW_NUMBER.search(text):
            keys = {key for key in self._aliases.values() if key.endswith(":" + m.group())}
            if len(keys) == 1:
                return keys.pop()
        return None

    def resolve(self, text: str) -> list[LegalHit]:
        """The articles cited in `text` (bracketed groups, or one bare label), in order, once each. Citations of
        articles that were never shown resolve to nothing."""
        out: list[LegalHit] = []
        for group in BRACKET.findall(text) or [text]:
            for piece in group.split(";"):
                m = PIECE.match(piece.strip())
                key = self._law(m["law"]) if m else None
                if key is None:
                    continue
                for num in NUM.findall(m["nums"]):
                    hit = self._articles.get((key, _norm(num)))
                    if hit is not None and hit not in out:
                        out.append(hit)
        return out
