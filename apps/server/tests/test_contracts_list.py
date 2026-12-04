from helpers import add_member, create_contract, share_with, signup


def test_create_and_list_contracts(client):
    signup(client)
    a = create_contract(client, "B contract")
    b = create_contract(client, "A contract")
    assert a["_id"] and a["status"] == "draft" and a["version"] == 1
    assert a["extraction"]["status"] == "pending" and a["clauses"] == []

    newest_first = client.get("/contracts").json()
    assert [c["_id"] for c in newest_first] == [b["_id"], a["_id"]]

    by_name = client.get("/contracts?sort_by=file_name&sort_order=asc").json()
    assert [c["file_name"] for c in by_name] == ["A contract", "B contract"]

    assert len(client.get("/contracts?limit=1&skip=1").json()) == 1
    assert client.get("/contracts?status=signed").json() == []
    assert client.get("/contracts?sort_by=password").status_code == 422


def test_contracts_are_isolated_per_org(client):
    signup(client)
    create_contract(client)
    client.post("/auth/logout")
    signup(client, "other@corp.dz", org="Corp")
    assert client.get("/contracts").json() == []


def test_delete_contract(client):
    signup(client)
    c = create_contract(client)
    assert client.delete(f"/contract/{c['_id']}").status_code == 200
    assert client.get("/contracts").json() == []
    assert client.delete(f"/contract/{c['_id']}").status_code == 404


def test_members_see_what_they_uploaded_and_what_they_were_given(client):
    signup(client)
    shared = create_contract(client, name="Shared")
    create_contract(client, name="Owner only")
    add_member(client, "member@acme.dz", "member")
    assert client.get("/contracts").json() == []  # nothing assigned yet
    create_contract(client, name="Mine")
    share_with(client, shared["_id"], "member@acme.dz")
    assert sorted(c["file_name"] for c in client.get("/contracts").json()) == ["Mine", "Shared"]



def test_stats(client):
    signup(client)
    create_contract(client)
    create_contract(client)
    assert client.get("/contracts/stats").json() == {
        "totalContracts": 2, "pendingContracts": 2, "completedContracts": 0,
        "discardedContracts": 0, "untreatedContracts": 2, "myContracts": 2,
    }
