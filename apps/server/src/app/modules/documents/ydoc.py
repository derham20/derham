"""A rich document in a shared Yjs document, laid out the way the editor's collaboration (y-prosemirror) reads it.

Each block is an XmlElement named after its node type, with its attributes; a block's text is an XmlText whose
formatting attributes are the marks ({"bold": {}, "textStyle": {"color": "#c00"}}); inline nodes (a line break) are
XmlElements between the texts. Both directions are needed: the server opens a room from the saved document, and saves
what people typed back as a document.
"""

from collections.abc import Iterable
from typing import Any, cast

from pycrdt import XmlElement, XmlFragment, XmlText

from app.modules.documents.richdoc import BLOCK_ATTRS, INLINE_NODES, Node, normalize

FIELD = "document"  # the editor's Collaboration extension reads this fragment (field: "document")


def _marks_to_attrs(marks: list[Node]) -> dict[str, Any]:
    return {m["type"]: dict(m.get("attrs") or {}) for m in marks}


def _write_children(parent: XmlFragment | XmlElement, nodes: list[Node]) -> None:
    text: XmlText | None = None
    for node in nodes:
        if node["type"] == "text":
            if text is None:
                text = XmlText()
                parent.children.append(text)
            text.insert(len(text), node["text"], _marks_to_attrs(node.get("marks") or []) or None)
            continue
        text = None
        element = XmlElement(node["type"], {k: v for k, v in (node.get("attrs") or {}).items()})
        parent.children.append(element)
        _write_children(element, node.get("content") or [])


def write(fragment: XmlFragment, doc: Node) -> None:
    """Replaces the fragment's content with the document (in the caller's transaction)."""
    while len(fragment.children):
        del fragment.children[len(fragment.children) - 1]
    _write_children(fragment, normalize(doc)["content"])


def _attrs(element: XmlElement) -> dict[str, Any]:
    out = {}
    for key, value in cast(Iterable[tuple[str, Any]], element.attributes):  # iterates (key, value)
        if isinstance(value, float) and value.is_integer():
            value = int(value)  # Yjs numbers arrive as floats
        elif isinstance(value, str) and value.isdigit() and key in ("level", "start", "colspan", "rowspan"):
            value = int(value)
        out[key] = value
    return out


def _read_children(parent: XmlFragment | XmlElement) -> list[Node]:
    nodes: list[Node] = []
    for child in parent.children:
        if isinstance(child, XmlText):
            for chunk, attrs in child.diff():
                if not isinstance(chunk, str) or not chunk:
                    continue
                marks = [{"type": name, **({"attrs": a} if a else {})} for name, a in (attrs or {}).items()]
                nodes.append({"type": "text", "text": chunk, **({"marks": marks} if marks else {})})
        elif isinstance(child, XmlElement):
            tag = child.tag or ""
            if tag in INLINE_NODES:
                attrs = _attrs(child)
                nodes.append({"type": tag, **({"attrs": attrs} if attrs else {})})
            elif tag in BLOCK_ATTRS:
                content = _read_children(child)
                attrs = _attrs(child)
                nodes.append({"type": tag, **({"attrs": attrs} if attrs else {}), **({"content": content} if content else {})})
    return nodes


def read(fragment: XmlFragment) -> Node:
    """The document the fragment holds now (normalized: whatever a client sent, only known formatting is kept)."""
    return normalize({"type": "doc", "content": _read_children(fragment)})
