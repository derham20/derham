"""After an edit, the clauses are carried over: unchanged ones keep their exact text, so their verdicts are reused."""

from app.modules.contracts.compliance import Party, Profile, context_hash
from app.modules.contracts.resplit import carry_over

OLD_TEXT = "# Préambule\nEntre les parties.\n\n# Article 1 Prix\nLe prix est de 100 EUR.\n\n" \
           "# Article 2 Livraison\nLivraison sous 10 jours.\n\n# Article 3 Droit\nDroit algérien."


def clauses_of(text: str) -> list[dict]:
    parts = ["# " + p for p in text.split("# ") if p.strip()]
    return [{"clause_id": f"c{i + 1}", "heading": p.split("\n")[0][2:], "text": p.strip(), "type": "other"}
            for i, p in enumerate(parts)]


OLD = clauses_of(OLD_TEXT)


def test_an_edit_stays_in_its_clause_and_the_others_keep_their_exact_text():
    new = OLD_TEXT.replace("100 EUR", "15 000 DZD")
    out = carry_over(new, OLD)
    assert [c["heading"] for c in out] == [c["heading"] for c in OLD]
    assert out[1]["text"] == "# Article 1 Prix\nLe prix est de 15 000 DZD."
    assert [c["text"] for i, c in enumerate(out) if i != 1] == [c["text"] for i, c in enumerate(OLD) if i != 1]


def test_a_new_section_becomes_a_new_clause_and_a_deleted_one_goes():
    new = OLD_TEXT.replace("# Article 2 Livraison\nLivraison sous 10 jours.\n\n",
                           "# Article 2 Paiement\nPaiement à 30 jours.\n\n")
    new += "\n\n# Article 4 Litiges\nTribunal d'Alger."
    out = carry_over(new, OLD)
    assert [c["heading"] for c in out] == ["Préambule", "Article 1 Prix", "Article 2 Livraison", "Article 3 Droit",
                                           "Article 4 Litiges"]
    assert out[2]["text"] == "# Article 2 Paiement\nPaiement à 30 jours."  # the edited clause, its new text
    assert [c["clause_id"] for c in out] == ["c1", "c2", "c3", "c4", "c5"]
    gone = carry_over(OLD_TEXT.replace("# Article 2 Livraison\nLivraison sous 10 jours.\n\n", ""), OLD)
    assert [c["heading"] for c in gone] == ["Préambule", "Article 1 Prix", "Article 3 Droit"]


def test_a_rewrite_splits_again():
    assert carry_over("Un tout autre contrat.\n\nAvec d'autres clauses.", OLD) is None
    assert carry_over(OLD_TEXT, []) is None  # nothing to carry over: the first split is the AI's


def test_the_context_ignores_how_the_profile_was_worded():
    one = Profile(parties=[Party(name="SARL Atlas", role="Supplier", kinds=["societe"])],
                  governing_law="Algerian law", currencies=["dzd"])
    again = Profile(parties=[Party(name="Atlas SARL", role="Seller", kinds=["societe"])],
                    governing_law="Droit algérien", currencies=["DZD"])
    assert context_hash("Sale", one, []) == context_hash("Sale", again, [])
    abroad = again.model_copy(update={"international": True, "currencies": ["EUR"]})
    assert context_hash("Sale", one, []) != context_hash("Sale", abroad, [])  # what decides verdicts still counts
