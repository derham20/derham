"""The formatted contract document: its text for analysis, Markdown import, HTML export, and the shared Yjs form."""

from pycrdt import Doc, XmlFragment

from app.modules.documents import richdoc, ydoc

DOC = {"type": "doc", "content": [
    {"type": "heading", "attrs": {"level": 1, "textAlign": "center"}, "content": [
        {"type": "text", "text": "Contrat de vente", "marks": [
            {"type": "bold"}, {"type": "textStyle", "attrs": {"color": "#1f3864", "fontFamily": "Times New Roman",
                                                              "fontSize": "18pt"}}]}]},
    {"type": "paragraph", "attrs": {"textAlign": "justify"}, "content": [
        {"type": "text", "text": "Le client paie "},
        {"type": "text", "text": "sous 60 jours", "marks": [{"type": "underline"}]},
        {"type": "hardBreak"},
        {"type": "text", "text": "à compter de la facture."}]},
    {"type": "orderedList", "attrs": {"start": 3}, "content": [
        {"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Prix"}]}]},
        {"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Livraison"}]}]}]},
    {"type": "table", "content": [
        {"type": "tableRow", "content": [
            {"type": "tableHeader", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Article"}]}]},
            {"type": "tableHeader", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Montant"}]}]}]},
        {"type": "tableRow", "content": [
            {"type": "tableCell", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Acier"}]}]},
            {"type": "tableCell", "attrs": {"colspan": 1}, "content": [
                {"type": "paragraph", "content": [{"type": "text", "text": "1 000 DZD"}]}]}]}]},
]}


def test_the_analysis_text_keeps_structure_as_lines():
    assert richdoc.to_text(DOC) == (
        "# Contrat de vente\n\n"
        "Le client paie sous 60 jours\nà compter de la facture.\n\n"
        "3. Prix\n4. Livraison\n\n"
        "| Article | Montant |\n|---|---|\n| Acier | 1 000 DZD |"
    )
    text = richdoc.to_text(DOC)
    assert [text[o:o + 5] for o in richdoc.block_offsets(DOC)] == ["# Con", "Le cl", "3. Pr", "| Art"]


def test_unknown_or_unsafe_content_is_dropped():
    dirty = {"type": "doc", "content": [
        {"type": "script", "content": [{"type": "text", "text": "alert(1)"}]},
        {"type": "paragraph", "attrs": {"textAlign": "left", "onclick": "x"}, "content": [
            {"type": "text", "text": "a", "marks": [
                {"type": "link", "attrs": {"href": "javascript:alert(1)"}},
                {"type": "textStyle", "attrs": {"color": "red; background: url(x)", "fontSize": "12pt"}},
                {"type": "evil"}]}]},
        {"type": "bulletList", "content": []},
    ]}
    assert richdoc.normalize(dirty) == {"type": "doc", "content": [
        {"type": "paragraph", "content": [
            {"type": "text", "text": "a", "marks": [{"type": "textStyle", "attrs": {"fontSize": "12pt"}}]}]}]}
    assert richdoc.normalize({"type": "doc"}) == richdoc.empty_doc()


def test_markdown_becomes_a_document():
    doc = richdoc.from_markdown("# Titre\n\nLe **client** paie <u>vite</u>.\n\n1. un\n2. deux\n\n| A | B |\n|---|---|\n| 1 | 2 |\n")
    kinds = [b["type"] for b in doc["content"]]
    assert kinds == ["heading", "paragraph", "orderedList", "table"]
    para = doc["content"][1]["content"]
    assert para[1] == {"type": "text", "text": "client", "marks": [{"type": "bold"}]}
    assert para[3] == {"type": "text", "text": "vite", "marks": [{"type": "underline"}]}
    assert richdoc.to_text(doc).startswith("# Titre\n\nLe client paie vite.")
    assert richdoc.from_markdown("") == richdoc.empty_doc()


def test_html_keeps_the_look_for_export():
    html = richdoc.to_html(DOC)
    assert '<h1 dir="ltr" style="text-align: center">' in html
    assert '<span style="color: #1f3864; font-family: Times New Roman; font-size: 18pt"><b>' not in html
    assert "font-family: Times New Roman" in html and "<u>sous 60 jours</u>" in html
    assert '<ol start="3">' in html and "<th>" in html and "<br>" in html
    assert "<script" not in richdoc.to_html(richdoc.normalize({"type": "doc", "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": "<script>x</script>"}]}]}))


def test_a_document_round_trips_through_the_shared_yjs_form():
    shared = Doc()
    fragment = shared.get(ydoc.FIELD, type=XmlFragment)
    ydoc.write(fragment, DOC)
    assert ydoc.read(fragment) == richdoc.normalize(DOC)
    # What the editor's collaboration layer expects: blocks named after node types, marks as text attributes.
    assert str(fragment).startswith('<heading level="1" textAlign="center"><bold><textStyle') or \
        str(fragment).startswith('<heading textAlign="center" level="1">')
    ydoc.write(fragment, richdoc.empty_doc())  # replacing it leaves only the new content
    assert ydoc.read(fragment) == richdoc.empty_doc()


def test_each_paragraph_runs_in_its_own_text_direction():
    doc = richdoc.from_markdown("المادة الأولى: Back-End Developer\n\nArticle 1 : المسمى الوظيفي\n\n- بند أول")
    html = richdoc.to_html(doc)
    assert html.startswith('<p dir="rtl">المادة') and '<p dir="ltr">Article 1' in html
    assert '<li dir="rtl">' in html  # as a browser's dir="auto": the first strong letter decides
