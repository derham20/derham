"""After an edit, the clauses carried over to the new text instead of split again by the AI.

A fresh AI split may draw the boundaries a little differently each time: then every clause's text differs from the
last check and none of its verdicts can be reused. Here each earlier clause is found again in the new text, in order:
an unchanged clause keeps its exact text (and so its verdicts); what is between the clauses found is the edited text,
given to the clauses it replaced (cut at their headings) or, when it is new, made into clauses of its own. When too
much changed to say which text belongs to which clause, None: the AI splits the document again.
"""

import re
from typing import Any

# A line that starts a clause on its own: a Markdown heading, "Article 5", "Art. 5", "المادة 5", "البند الخامس".
HEADING = re.compile(r"^(?:#{1,6}\s+.+|\s*(?:article|art\.)\s*\d+.*|\s*(?:المادة|البند|الفصل)\s+\S+.*)$", re.I | re.M)
MIN_KEPT = 0.5  # at least half the earlier clauses found unchanged, else split again


def _heading_of(line: str) -> str:
    return re.sub(r"^#{1,6}\s+", "", line).strip()[:120]


def _new_clauses(text: str) -> list[dict[str, Any]]:
    """Inserted text as clauses, cut at the lines that start one."""
    starts = [m.start() for m in HEADING.finditer(text)]
    if not starts or starts[0] != 0:
        starts = [0, *starts]
    out = []
    for i, s in enumerate(starts):
        body = text[s:starts[i + 1] if i + 1 < len(starts) else len(text)].strip()
        if body:
            first = body.split("\n", 1)[0]
            out.append({"heading": _heading_of(first) if HEADING.fullmatch(first) else "", "text": body,
                        "level": 1, "type": "other", "confidence": 0.6})
    return out


def _fill(gap: str, replaced: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """The edited text between two unchanged clauses, given to the clauses it replaced."""
    if not gap.strip():
        return []  # those clauses were deleted
    if not replaced:
        return _new_clauses(gap)
    if len(replaced) == 1:
        return [{**replaced[0], "text": gap.strip()}]
    # Several edited clauses in one stretch: cut it where each one's heading (or first line) still is.
    cuts, pos = [], 0
    for c in replaced:
        marker = (c.get("text") or "").strip().split("\n", 1)[0].strip()
        at = gap.find(marker, pos) if marker else -1
        if at < 0:
            if c is replaced[0]:
                at = 0  # its first line was edited: it still starts the stretch
            else:
                return None  # can't tell where this clause now is
        cuts.append(at)
        pos = at + max(1, len(marker))
    cuts[0] = 0
    out = []
    for i, c in enumerate(replaced):
        body = gap[cuts[i]:cuts[i + 1] if i + 1 < len(cuts) else len(gap)].strip()
        if body:
            out.append({**c, "text": body})
    return out


def carry_over(content: str, old: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """The clauses of the edited `content`, carried over from the earlier ones; None to split again."""
    if not old or not content.strip():
        return None
    placed: list[tuple[int, int, int]] = []  # (earlier clause, start, end) of each clause found unchanged
    pos = 0
    for i, c in enumerate(old):
        text = (c.get("text") or "").strip()
        at = content.find(text, pos) if text else -1
        if at >= 0:
            placed.append((i, at, at + len(text)))
            pos = at + len(text)
    if len(placed) < MIN_KEPT * len(old):
        return None
    clauses: list[dict[str, Any]] = []
    prev_end, prev_i = 0, -1
    for i, start, end in [*placed, (len(old), len(content), len(content))]:
        filled = _fill(content[prev_end:start], old[prev_i + 1:i])
        if filled is None:
            return None
        clauses += filled
        if i < len(old):
            clauses.append({**old[i], "text": content[start:end]})
        prev_end, prev_i = end, i
    return [{**c, "clause_id": f"c{n + 1}"} for n, c in enumerate(clauses)]
