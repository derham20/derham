from app.modules.legal.citations import CitationIndex, label
from app.modules.legal.service import LegalHit


def hit(text_key, law_name, num, lang="fr"):
    return LegalHit(ref=f"{text_key}:{num}:{lang}", text_key=text_key, law_name=law_name, law_title="t", lang=lang,
                    article_num=num, status="original", heading_path="", body="b", quality="ok",
                    source_url="https://x", page=None)


def test_labels_resolve_to_the_articles_shown_only():
    index = CitationIndex()
    civil = [hit("ordonnance:75-58", "Civil Code (Ord. 75-58)", n) for n in ("106", "324 bis 1")]
    labour = [hit("loi:90-11", "Labour Relations Law (Law 90-11)", n) for n in ("12", "14")]
    consumer = hit("loi:09-03", "Consumer Protection Law (Law 09-03)", "3")
    traffic = hit("ordonnance:09-03", "Road Traffic Ordinance (Ord. 09-03)", "3")
    for h in [*civil, *labour, consumer, traffic, hit("loi:90-11", "Labour Relations Law (Law 90-11)", "12", "ar")]:
        index.add(h)
    assert label(civil[1]) == "Civil Code art. 324 bis 1"
    assert len(index.hits) == 6  # the Arabic copy of art. 12 shares its label

    text = ("Notarised [Civil Code art. 324 bis 1]. Fixed term [Labour Relations Law arts. 12, 14; Civil Code "
            "art. 106] and again [Law 90-11 art. 12]. Consumer [Law 09-03 art. 3]. Unknown [Civil Code art. 1] [7].")
    assert index.resolve(text) == [civil[1], *labour, civil[0], consumer]
    assert index.resolve("Ord. 09-03 art. 3") == [traffic]  # a bare label, as discovery returns them
    assert index.resolve("[3]") == []
