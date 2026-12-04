"""FR-AI-13: an edit the assistant proposes, worked out on a formatted document (richdoc). Used to check a proposal
before showing it, and to apply it when nobody has the contract open live (the live path types it in the room)."""

import json
import re
from typing import Literal

from app.modules.documents import richdoc

Kind = Literal["replace", "insert", "delete"]
HEADING_MARK = re.compile(r"^#{1,6}\s+", re.M)


def plain(text: str) -> str:
    """The words as the live document holds them: no Markdown heading marks (the text view adds them)."""
    return HEADING_MARK.sub("", text).strip()


def find_exact(doc: richdoc.Node, quote: str) -> str | None:
    """The contract's own words for a quote: as given, or with its spacing and line breaks differing. None when
    the words aren't there in that order (the assistant misquoted)."""
    text, quote = richdoc.to_text(doc), quote.strip()
    if not quote:
        return None
    if quote in text:
        return quote
    words = quote.split()
    found = re.search(r"\s+".join(re.escape(w) for w in words), text)
    return found.group(0) if found else None


def _block_text(block: richdoc.Node) -> str:
    return richdoc.to_text({"type": "doc", "content": [block]})


def _splice(blocks: list[richdoc.Node], words: str, new_text: str) -> bool:
    """Replaces `words` inside one paragraph even across bold or coloured runs (replace_text only does it within a
    run): each character keeps its formatting, the new words take the formatting of the first one they replace.
    Changes `blocks` in place; False when no single paragraph holds the words."""
    for block in blocks:
        nodes = block.get("content") or []
        if nodes and all(n.get("type") == "text" for n in nodes):
            chars = [(ch, json.dumps(n.get("marks") or [], sort_keys=True)) for n in nodes for ch in n["text"]]
            at = "".join(c for c, _ in chars).find(words)
            if at < 0:
                continue
            look = chars[at][1]
            chars[at:at + len(words)] = [(c, look) for c in new_text]
            runs: list[richdoc.Node] = []
            for ch, marks in chars:
                if runs and runs[-1]["_marks"] == marks:
                    runs[-1]["text"] += ch
                else:
                    runs.append({"type": "text", "text": ch, "_marks": marks})
            block["content"] = [{"type": "text", "text": r["text"], **({"marks": json.loads(r["_marks"])}
                                                                       if r["_marks"] != "[]" else {})}
                                for r in runs]
            return True
        if nodes and _splice([n for n in nodes if n.get("content")], words, new_text):  # lists, tables
            return True
    return False


def apply_edit(doc: richdoc.Node, kind: Kind, target: str, new_text: str) -> richdoc.Node | None:
    """The document with the edit made, keeping the formatting around it; None when `target` isn't in it."""
    doc = richdoc.normalize(doc)
    blocks = doc["content"]
    if kind == "insert":  # new paragraphs right after the block that ends the quoted passage
        anchor = target.strip().splitlines()[-1].strip() if target.strip() else ""
        for i, block in enumerate(blocks):
            if anchor and anchor in _block_text(block):
                added = richdoc.normalize(richdoc.from_markdown(new_text.strip()))["content"]
                return {**doc, "content": blocks[: i + 1] + added + blocks[i + 1:]}
        return None
    if kind == "delete":  # a whole paragraph goes entirely, not leaving an empty one behind
        for i, block in enumerate(blocks):
            if _block_text(block).strip() == target.strip():
                return {**doc, "content": blocks[:i] + blocks[i + 1:]}
    replacement = new_text.strip() if kind == "replace" else ""
    if (edited := richdoc.replace_text(doc, target, replacement)) is not None:
        return edited
    copy = json.loads(json.dumps(doc))
    return copy if _splice(copy["content"], plain(target), replacement) else None
