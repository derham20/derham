"""Which sections of a contract an edit touched, and how a batch of live edits becomes changes (FR-COL-02).

A section starts at a line that is a markdown heading ("# ...") or the heading of a clause found by extraction, and
runs to the next one; text before the first is the preamble. People who edited the same section share one change as
co-authors; people who edited different sections each get their own change, like separate commits.
"""

import re
from dataclasses import dataclass, field
from uuid import UUID

PREAMBLE = "Preamble"
_MARKDOWN_HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$")


def _normalise(line: str) -> str:
    return re.sub(r"\s+", " ", line.strip().strip("#*_:").strip()).casefold()


@dataclass(frozen=True)
class Section:
    key: str  # its heading, numbered when repeated ("Payment", "Payment (2)")
    start: int  # character offsets in the text: text[start:end] is the section
    end: int


def split_sections(text: str, clause_headings: list[str]) -> list[Section]:
    """The text cut into sections that cover all of it, in order."""
    known = {_normalise(h) for h in clause_headings if _normalise(h)}
    starts: list[tuple[int, str]] = []
    offset = 0
    for line in text.splitlines(keepends=True):
        md = _MARKDOWN_HEADING.match(line.rstrip("\r\n"))
        title = md.group(1).strip() if md else line.strip()
        if title and (md or _normalise(line) in known):
            starts.append((offset, title))
        offset += len(line)
    if not starts or starts[0][0] > 0:
        starts.insert(0, (0, PREAMBLE))
    seen: dict[str, int] = {}
    sections = []
    for i, (start, title) in enumerate(starts):
        seen[title] = seen.get(title, 0) + 1
        key = title if seen[title] == 1 else f"{title} ({seen[title]})"
        end = starts[i + 1][0] if i + 1 < len(starts) else len(text)
        sections.append(Section(key, start, end))
    return sections


def changed_span(before: str, after: str) -> tuple[int, int, int]:
    """(start, end in before, end in after) of the one region that differs, from the common prefix and suffix."""
    limit = min(len(before), len(after))
    start = 0
    while start < limit and before[start] == after[start]:
        start += 1
    tail = 0
    while tail < limit - start and before[-1 - tail] == after[-1 - tail]:
        tail += 1
    return start, len(before) - tail, len(after) - tail


def _keys_over(sections: list[Section], start: int, end: int) -> set[str]:
    """Sections overlapping [start, end); an insertion (start == end) belongs to the section it lands in."""
    if start == end:
        return {next((s.key for s in sections if s.start <= start < s.end), sections[-1].key)}
    return {s.key for s in sections if s.start < end and start < s.end}


def touched_sections(before: str, after: str, clause_headings: list[str]) -> set[str]:
    """The sections one edit changed: where text was removed (in `before`) or added (in `after`)."""
    if before == after:
        return set()
    start, end_before, end_after = changed_span(before, after)
    keys = set()
    if end_before > start:  # text removed
        keys |= _keys_over(split_sections(before, clause_headings), start, end_before)
    if end_after > start:  # text added
        keys |= _keys_over(split_sections(after, clause_headings), start, end_after)
    return keys


@dataclass
class Change:
    author_ids: list[UUID]  # the first is the author, the others co-authors
    content: str  # the whole text once this change is applied
    sections: list[str] = field(default_factory=list)


def plan_changes(base: str, current: str, edits: dict[UUID, set[str]], clause_headings: list[str]) -> list[Change]:
    """Turns the edits made since `base` was saved into changes to save in order, ending with `current`.

    `edits` maps each editor, in the order they started editing, to the sections they touched. Editors who touched
    a common section are grouped (transitively) into one co-authored change; separate groups become separate
    changes, each applying only its sections. When the section structure itself changed (a heading added, removed
    or renamed), the sections can't be told apart, so everything becomes one co-authored change.
    """
    editors = [u for u, keys in edits.items() if keys]
    if not editors or base == current:
        return []
    groups: list[tuple[list[UUID], set[str]]] = []
    for user in editors:
        keys = set(edits[user])
        joined = [g for g in groups if g[1] & keys]
        for g in joined:
            groups.remove(g)
        members = [u for g in joined for u in g[0]] + [user]
        groups.append((sorted(members, key=editors.index), keys.union(*(g[1] for g in joined))))
    groups.sort(key=lambda g: editors.index(g[0][0]))

    def everyone() -> list[Change]:
        all_keys = sorted(set().union(*(g[1] for g in groups)))
        return [Change(editors, current, all_keys)]

    if len(groups) == 1:
        return everyone()
    base_sections, current_sections = split_sections(base, clause_headings), split_sections(current, clause_headings)
    if [s.key for s in base_sections] != [s.key for s in current_sections]:
        return everyone()
    parts = [base[s.start:s.end] for s in base_sections]
    index = {s.key: i for i, s in enumerate(current_sections)}
    changes = []
    for authors, keys in groups:
        for key in keys:
            s = current_sections[index[key]]
            parts[index[key]] = current[s.start:s.end]
        content = "".join(parts)
        if not changes or content != changes[-1].content:
            changes.append(Change(authors, content, sorted(keys)))
    if not changes or changes[-1].content != current:  # an edit fell outside the sections it was counted in
        return everyone()
    return changes
