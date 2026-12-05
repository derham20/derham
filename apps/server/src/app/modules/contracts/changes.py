"""FR-WF-02: what changed between the original and the version under review, and who changed it.

The kept versions are walked oldest first, like `git blame`: each line of the version under review is credited to
the version (and its author and live co-authors) that last wrote it, and each line of the original that is gone is
credited to whoever removed it. The two texts are then aligned side by side for the reviewer.
"""

from dataclasses import dataclass, field
from difflib import SequenceMatcher
from typing import Any


@dataclass
class Version:
    version: int
    author_id: str | None
    co_author_ids: list[str]
    content: str


@dataclass
class _Line:
    text: str
    origin: int | None  # its index in the original, while it is the original's line unchanged
    by: list[str] = field(default_factory=list)  # who wrote it (empty: it is in the original)
    version: int | None = None


def _lines(text: str) -> list[str]:
    return text.replace("\r\n", "\n").split("\n")


def _people(v: Version) -> list[str]:
    return [p for p in [v.author_id, *v.co_author_ids] if p]


def compare(versions: list[Version]) -> dict[str, Any]:
    """{base_version, final_version, rows, authors}: rows side by side, each {kind, left, right}.

    kind is "same", "added", "removed" or "changed"; left is a line of the original ({text, removed_by,
    removed_in} when it is gone), right a line of the version under review ({text, added_by, added_in} when someone
    wrote it). authors: everyone credited, in order of appearance."""
    if not versions:
        return {"base_version": None, "final_version": None, "rows": [], "authors": []}
    base = versions[0]
    original = _lines(base.content)
    current = [_Line(text, i) for i, text in enumerate(original)]
    removed: dict[int, tuple[list[str], int]] = {}  # original line index -> (who removed it, in which version)

    for v in versions[1:]:
        new = _lines(v.content)
        if new == [line.text for line in current]:
            continue
        matcher = SequenceMatcher(None, [line.text for line in current], new, autojunk=False)
        out: list[_Line] = []
        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                out.extend(current[i1:i2])
                continue
            for line in current[i1:i2]:  # replaced or deleted: an original line among them is now gone
                if line.origin is not None:
                    removed[line.origin] = (_people(v), v.version)
            out.extend(_Line(text, None, _people(v), v.version) for text in new[j1:j2])
        current = out

    final = [line.text for line in current]
    rows: list[dict[str, Any]] = []
    authors: list[str] = []

    def credit(people: list[str]) -> list[str]:
        for p in people:
            if p not in authors:
                authors.append(p)
        return people

    def left(i: int) -> dict[str, Any]:
        if i in removed:
            by, version = removed[i]
            return {"text": original[i], "removed_by": credit(by), "removed_in": version}
        return {"text": original[i]}

    def right(j: int) -> dict[str, Any]:
        line = current[j]
        if line.origin is None:
            return {"text": line.text, "added_by": credit(line.by), "added_in": line.version}
        return {"text": line.text}

    for tag, i1, i2, j1, j2 in SequenceMatcher(None, original, final, autojunk=False).get_opcodes():
        if tag == "equal":  # the same as the original (even if rewritten and put back since): unchanged
            rows.extend({"kind": "same", "left": {"text": original[i]}, "right": {"text": final[j]}}
                        for i, j in zip(range(i1, i2), range(j1, j2)))
            continue
        lefts, rights = list(range(i1, i2)), list(range(j1, j2))
        for k in range(max(len(lefts), len(rights))):
            row_left = left(lefts[k]) if k < len(lefts) else None
            row_right = right(rights[k]) if k < len(rights) else None
            kind = "changed" if row_left and row_right else "removed" if row_left else "added"
            rows.append({"kind": kind, "left": row_left, "right": row_right})
    return {"base_version": base.version, "final_version": versions[-1].version, "rows": rows, "authors": authors}
