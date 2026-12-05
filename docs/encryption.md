# Encryption at rest: running it

How Derham keeps contracts encrypted, and the operations a deployment needs. The code is
`apps/server/src/app/core/crypto.py` and `apps/server/src/app/modules/security/rotation.py`; the rules are
FR-SEC-01 to FR-SEC-04 in the [PRD](PRD.md).

## Keys

```
MASTER_KEYS (server environment only)       v1, v2 ... the newest seals, older ones still open
   └─ wraps ─> organisation keys (org_keys)  one per organisation and version, stored wrapped
                  └─ seal ─> contract text, documents, clauses, findings, versions, review notes, chats
                  └─ wrap ─> file keys (object_keys) ─ seal ─> each stored file
```

- **Never** put a master key in git, the database, a backup or a ticket. Keep a copy **offline**, apart from database
  backups, readable by two people. **Losing every master key loses all the data.**
- First setup: `docker compose exec -e PYTHONPATH=/app/src server python -m app.modules.security.rotation new-master-key`,
  put the line in `.env` as `MASTER_KEYS=v1:...`, restart the server.
- Existing data (before encryption): `... rotation encrypt-existing` seals everything not sealed yet, files included.
  Safe to run more than once.

All commands below run as `docker compose exec -e PYTHONPATH=/app/src server python -m app.modules.security.rotation <command>`.

| Command | What it does |
|---|---|
| `status` | Master keys configured; per organisation, its key versions and how many values and files each one seals (`plain`: not sealed yet) |
| `encrypt-existing` | Seals every value and file not sealed yet |
| `new-master-key` | Prints the next master key line (`vN:...`) |
| `rotate-master` | Re-wraps every organisation key with the newest master key (data untouched) |
| `rotate-org [ORG_ID]` | New key for one organisation (or all): re-seals its data, re-wraps its file keys, retires the old version once unused |
| `destroy-retired [--days 35]` | Destroys keys retired that long ago and used by nothing: their old backups can't be opened any more |

## Routine rotation (yearly, or when someone with server access leaves)

1. `new-master-key`; append it: `MASTER_KEYS=v1:...,v2:...`; restart the server.
2. `rotate-master`.
3. `status`: once no organisation key shows `wrapped_by: v1`, remove `v1` from `MASTER_KEYS` and restart.

Organisation keys: `rotate-org` every one to two years. It's resumable: if `still_in_use` isn't empty (rows edited
during the run), run it again.

## If a master key leaks

1. New master key, `rotate-master`, remove the leaked version.
2. **Also** `rotate-org` for every organisation: with the leaked key and an old dump, the old organisation keys could
   still be unwrapped, so the data itself must be re-sealed with new keys.
3. After backups older than the incident have expired: `destroy-retired`.

## Deleting an organisation

Its keys go with it: everything it sealed, in every backup, can no longer be opened.

## What this doesn't cover

- Data in transit: that needs HTTPS (not enabled yet).
- The AI provider receives the text it analyses.
- The running server can read everything (it has to, to analyse): protect access to the server and its environment.
