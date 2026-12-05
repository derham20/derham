"""FR-WF-02: a reviewer sees the original next to the version under review, each change credited to its author."""

from app.modules.contracts.changes import Version, compare
from helpers import add_member, create_contract, login, share_with, signup

AMINA, KARIM = "u-amina", "u-karim"


def test_each_line_is_credited_to_who_last_wrote_it_and_removals_to_who_removed_them():
    v1 = Version(1, AMINA, [], "Title\nPayment in 60 days.\nDelivery in 10 days.\nAlgerian law.")
    v2 = Version(2, KARIM, [], "Title\nPayment in 30 days.\nDelivery in 10 days.\nAlgerian law.")
    v3 = Version(3, AMINA, [KARIM], "Title\nPayment in 30 days.\nAlgerian law.\nDisputes go to Algiers courts.")
    out = compare([v1, v2, v3])
    assert (out["base_version"], out["final_version"]) == (1, 3)
    rows = [(r["kind"], (r["left"] or {}).get("text"), (r["right"] or {}).get("text")) for r in out["rows"]]
    assert rows == [
        ("same", "Title", "Title"),
        ("changed", "Payment in 60 days.", "Payment in 30 days."),
        ("removed", "Delivery in 10 days.", None),
        ("same", "Algerian law.", "Algerian law."),
        ("added", None, "Disputes go to Algiers courts."),
    ]
    changed, removed, added = out["rows"][1], out["rows"][2], out["rows"][4]
    assert (changed["right"]["added_by"], changed["right"]["added_in"]) == ([KARIM], 2)  # Karim's edit in v2
    assert (changed["left"]["removed_by"], changed["left"]["removed_in"]) == ([KARIM], 2)
    assert (removed["left"]["removed_by"], removed["left"]["removed_in"]) == ([AMINA, KARIM], 3)  # live, together
    assert added["right"]["added_by"] == [AMINA, KARIM]
    assert out["authors"] == [KARIM, AMINA]


def test_a_line_rewritten_twice_is_credited_to_the_last_writer():
    out = compare([Version(1, AMINA, [], "Price: 100 DZD."), Version(2, AMINA, [], "Price: 120 DZD."),
                   Version(3, KARIM, [], "Price: 150 DZD.")])
    assert out["rows"][0]["right"] == {"text": "Price: 150 DZD.", "added_by": [KARIM], "added_in": 3}


def test_no_edit_means_no_change():
    out = compare([Version(1, AMINA, [], "One.\nTwo.")])
    assert [r["kind"] for r in out["rows"]] == ["same", "same"] and out["authors"] == []


def test_the_changes_of_a_contract_name_their_authors(client):
    signup(client)  # admin@acme.dz, "Test User"
    c = create_contract(client, name="Supply.pdf", content="# Supply\n\nThe buyer pays in 60 days.")
    owner_edit = client.patch(f"/contract/{c['_id']}", json={
        "content": "# Supply\n\nThe buyer pays in 30 days.", "expected_version": c["version"]})
    assert owner_edit.status_code == 200, owner_edit.text
    add_member(client, "member@acme.dz", "member")
    share_with(client, c["_id"], "member@acme.dz")
    member_edit = client.patch(f"/contract/{c['_id']}", json={
        "content": "# Supply\n\nThe buyer pays in 30 days.\n\nPrices are in DZD.",
        "expected_version": owner_edit.json()["version"]})
    assert member_edit.status_code == 200, member_edit.text

    res = client.get(f"/contract/{c['_id']}/changes")
    assert res.status_code == 200, res.text
    body = res.json()
    added = {r["right"]["text"]: r["right"]["added_by"] for r in body["rows"] if r["right"] and r["right"]["added_by"]}
    names = {a["id"]: a["name"] for a in body["authors"]}
    assert {names[a] for a in added["The buyer pays in 30 days."]} == {"Test User"}
    assert len(names) == 2 and set(added) >= {"The buyer pays in 30 days.", "Prices are in DZD."}
    assert added["Prices are in DZD."] != added["The buyer pays in 30 days."]  # two people, two credits

    login(client, "admin@acme.dz")
    other = create_contract(client, name="Private.pdf")
    login(client, "member@acme.dz")
    assert client.get(f"/contract/{other['_id']}/changes").status_code == 404  # access rules apply
