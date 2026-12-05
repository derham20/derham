# Derham

**AI contract review for Algerian law.** Upload or write a contract in French, Arabic or English; Derham splits it
into clauses, reads its key facts, checks every clause against Algerian law and your own policies (each finding with
its legal basis), and supports a team review, from first draft to approval and signature. A legal assistant answers
questions from a corpus of 17,939 Algerian law articles and cites them.

- [Running the app](#running-the-app)
- [Using the app](#using-the-app)
- [Roles and permissions](#roles-and-permissions)
- [Good to know](#good-to-know)
- [System design](#system-design)
- [Security](#security)
- [Project layout and docs](#project-layout-and-docs)

---

## Running the app

### Prerequisites

- **Docker** with Docker Compose, and **make**.
- For the tests and local development only: [uv](https://docs.astral.sh/uv/) (Python) and
  [pnpm](https://pnpm.io/) (Node 22).

### 1. Configure

```bash
cp .env.example .env
```

Then fill in `.env`:

| Setting | What for | Required |
|---|---|---|
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` (and `LLM_FAST_MODEL`) | The language model: any OpenAI-compatible API | Yes |
| `EMBED_BASE_URL`, `EMBED_API_KEY`, `EMBED_MODEL`, `EMBED_DIM` | Embeddings for searching the law corpus (without them, search falls back to full text) | Recommended |
| `MASTER_KEYS` | Encryption at rest: generate one with `python3 -c "import base64,os;print('v1:'+base64.b64encode(os.urandom(32)).decode())"` and **back it up offline**: losing it loses the data | Yes |
| `SMTP_*`, `APP_URL` | Sending invitation emails (`make mail-test TO=you@example.com` checks them) | For invitations |
| `RATE_LIMIT_ENABLED`, `TRUSTED_PROXY_HOPS` | Rate limiting; `TRUSTED_PROXY_HOPS=2` behind ngrok + nginx in production | Defaults are fine locally |

Never commit `.env`: it holds API keys and the master key.

### 2. Start

```bash
make up          # builds and starts the client, the API, PostgreSQL, Redis and the file store
make seed-law    # once: loads the law corpus and the built-in Algerian policies (embeddings are cached)
```

- App: <http://localhost:3001>
- API docs: <http://localhost:8000/docs>
- File store console: <http://localhost:9001>

### Everyday commands

| Command | What it does |
|---|---|
| `make up` / `make down` | Start / stop everything (the database is kept) |
| `make logs` | Follow the API's logs |
| `make migrate` | After a `git pull` with a database change: apply the migrations, keeping your data (safe to rerun) |
| `make reset` | Wipe the database and start fresh |
| `make test` | Backend tests (against real PostgreSQL, Redis and the file store) |
| `make check-frontend` | Install, type-check and build the client |
| `make data-export` / `make data-import FILE=…` | Save or restore the database and uploaded files |
| `make share` | A temporary public link to your local app (ngrok) |
| `make deploy` | Ship what's pushed to the server ([docs/DEPLOY.md](docs/DEPLOY.md)) |

**Upgrading an existing database to encryption at rest:** set `MASTER_KEYS`, run `make migrate`, restart the API,
then encrypt what's already stored, once:

```bash
docker compose exec -e PYTHONPATH=/app/src server python -m app.modules.security.rotation encrypt-existing
```

### Benchmark

`cd apps/server && uv run python -m evals.run` measures the AI features against the real model (document type,
clause boundaries, key facts, violations caught, false alarms, law search, the assistant's citations, the poisoning
detector). Results land in `apps/server/evals/results/`.

---

## Using the app

1. **Sign up and create your organisation.** You become its owner.
2. **Invite your team** (Settings → Team): enter their emails and choose a role. They get an email; they can also just
   sign up with the invited address, and they join your organisation automatically.
3. **Add a contract** with **+**: upload a file (PDF, Word, text or a photo or scan of the pages), or write one in the
   editor.
4. **Let it analyse.** Derham reads the text, splits it into clauses, recognises the kind of document and reads its key
   facts, then runs the compliance check. Progress shows live; a contract takes about 2 to 4 minutes.
5. **Read the results** on the contract page:
   - the **score** and the **verdict**, with the findings by severity;
   - **Key facts** (parties, salary, rent, term…), highlighted in the document;
   - **Findings**, each pointing at its clause with the rule, its legal basis and a suggested fix (**Fix** drafts a
     corrected clause);
   - **By clause**: every rule each clause was checked against.
6. **Edit** the contract in the editor, alone or together (live co-editing, with each person's cursor). Every saved
   change is a version you can reopen (History), with who made it. After an edit, only what changed is checked again.
7. **Submit for review.** An owner or a legal reviewer clicks **Start review**: the original and the version under
   review appear side by side, each person's changes in their colour. Then they **approve**, **request changes** in
   specific clauses (the author fixes them and resubmits), or **reject** with a reason. The author is notified with the
   note.
8. **Sign and export.** An approved contract is complete (its text is locked); sign it with a drawn signature and
   export it as a PDF that keeps its look.
9. **Ask the assistant** (AI chat) about Algerian law or one of your contracts: it searches the law corpus, answers
   with citations to the articles (each with its official link), and can propose edits you accept or reject.
10. **Policies:** import the shared Algerian policy packs or write your own; the compliance check uses your active
    policies (otherwise the built-in Algerian ones).

**Preferences** (Settings): interface language (English, French, Arabic; Arabic reads right to left) and theme
(light, dark, or your device's). The language switcher is also on the sign-in page.

---

## Roles and permissions

| | Owner | Legal reviewer | Member |
|---|:---:|:---:|:---:|
| See contracts they uploaded or were assigned | ✓ | ✓ | ✓ |
| See **every** contract of the organisation | ✓ | | |
| See every contract **under review** (and the ones they decided) | ✓ | ✓ | |
| Upload, write, edit and analyse their contracts; use the assistant | ✓ | ✓ | ✓ |
| Submit a contract for review, resubmit after changes | ✓ | ✓ | ✓ |
| **Approve, reject or request changes** | ✓ | ✓ | |
| Sign an approved contract, export it | ✓ | ✓ | ✓ |
| Delete a contract | ✓ (any) | their own | their own |
| Assign contracts to people | ✓ | | |
| Manage the policy library | ✓ | ✓ | ✓ |
| Invite people, change roles, remove members, set the organisation's logo | ✓ | | |

A contract out of someone's reach answers "not found" (its existence isn't revealed). An approved or signed contract
can't be edited any more.

---

## Good to know

- **Invitation emails often land in spam**, especially from a new sending domain. Ask invitees to check their spam or
  junk folder and mark the message "not spam". If it never arrives, they can simply **sign up with the invited email
  address**: they join the organisation automatically. (`make mail-test` checks the mail settings; a sending domain
  with SPF, DKIM and DMARC records helps delivery.)
- **PDFs work best.** A PDF with real text (exported from Word, not scanned) is read exactly, with its layout, fonts
  and logos. Scans and photos go through OCR: slower, and as good as the image. Word (`.docx`) and text files are
  supported too. Up to 20 MB per file.
- **Exports are PDFs** of the latest version (or any saved version), keeping the contract's look, logos and Arabic
  text.
- **Analysis takes minutes**, and you can leave the page: progress resumes when you come back. Re-checks after an edit
  are faster (only the changed clauses).
- **AI findings support a decision; they aren't legal advice.** Each one cites its legal basis so a lawyer can verify
  it. Text inside a contract addressed to an AI (or hidden text) is flagged as a red flag and never obeyed.
- **Limits:** the API rate-limits heavy use (for example 30 assistant messages per 10 minutes, 60 analyses an hour);
  over a limit it answers "Too many requests" with how long to wait.
- **After the upgrade to encryption, everyone signs in once more** (sessions are now stored differently).
- **Keep the master key safe** (`MASTER_KEYS`): without it, nothing stored can be read. See
  [docs/encryption.md](docs/encryption.md) for backups and key rotation.

---

## System design

```
Browser ──HTTPS──▶ ngrok ──▶ nginx (the app; /api → API)
                                   │
              internal Docker network: API (FastAPI) · PostgreSQL + pgvector · Redis · RustFS (S3)
                                   │
                     AI providers over HTTPS: the language model (OpenAI-compatible) and embeddings
```

| Part | Technology | Role |
|---|---|---|
| Client | React 19, TypeScript, TanStack Router/Query, Tailwind v4, TipTap, Yjs | The app, the rich editor with live co-editing, three languages, light/dark |
| API | Python, FastAPI, sqlc | REST, Server-Sent Events (progress, streamed answers), WebSockets (co-editing) |
| Database | PostgreSQL 17 + pgvector | Contracts, versions, policies, users, the law corpus and its embeddings, the audit log |
| Cache, jobs | Redis 7 | Job progress, sessions, the model-answer cache, rate-limit counters |
| Files | RustFS (S3-compatible) | Uploaded originals, document images, PDF exports |

**The AI provider is configuration, not code.** The language model and the embeddings are OpenAI-compatible APIs
set in `.env` (`LLM_*`, `EMBED_*`); the provider can be changed at any moment with a restart, no code change. This
proof of concept uses **external hosted providers** (Z.ai GLM for the model, NVIDIA for the embeddings); production
can switch to a provider under a no-retention agreement or a self-hosted model the same way (a new embeddings model
means re-embedding the corpus once with `make seed-law`).

**The analysis pipeline:** extraction (the model marks where clauses start; the text is cut there, so a clause is
always the contract's own words) → key facts (per document type) → compliance check (rules selected by code from their
scope, matched to clauses by the model, then one verdict per clause, each citing its legal basis) → a score weighted
by severity. Verdicts are cached by clause text, so an edit only re-checks what changed.

**The assistant** is agentic retrieval: a hybrid search (vectors + full text) of the law corpus first, then the model
answers and may call read-only tools (search again, open an article, look at the user's contracts, clauses and
policies). Sources are built from the articles actually retrieved, never from links the model writes.

Each AI pipeline, with sequence diagrams and the speed work, is in [docs/ai.md](docs/ai.md). The reasons behind each
choice, the design system and the benchmark results are in [docs/benchmark.md](docs/benchmark.md).

---

## Security

| Layer | Measures |
|---|---|
| **Access** | Roles (owner, legal reviewer, member) enforced in SQL by every query; organisations isolated; out-of-reach contracts answer "not found" |
| **Accounts** | Passwords hashed with Argon2id; constant-time sign-in (no account enumeration); `HttpOnly`, `SameSite=Lax` session cookies (`Secure` over HTTPS); Redis stores only a hash of each session token |
| **Abuse** | Rate limits per caller, tighter on sign-in (per address, whatever the email), sign-up, invitations, the AI and uploads; 429 with `Retry-After` |
| **Encryption at rest** | AES-256-GCM on contract text, documents, clauses, findings, versions, review notes, chats, edit proposals and every stored file; each value bound to its organisation, table and column. Keys in three levels: master keys only in the environment → one key per organisation → one key per file. Rotation without downtime, crypto-shredding of retired keys ([docs/encryption.md](docs/encryption.md)) |
| **In transit** | HTTPS from the browser (TLS ends at ngrok); services on an internal Docker network with no published ports; HTTPS to the AI providers. HSTS and TLS between containers are documented but not enforced yet |
| **AI safety (RAG poisoning)** | Untrusted text cleaned before any model reads it; prompts treat documents as data, never orders; AI-aimed and hidden text detected (English, French, Arabic) and reported; such clauses can't come out "compliant"; the assistant's tools only read; the law corpus only from official sources |
| **Audit** | A hash-chained activity log per organisation (decisions, edits, key rotations); logs never quote contracts |

Known limits: in this proof of concept the external AI providers receive the text they analyse (switchable to a
no-retention or self-hosted provider in `.env`), and the running server can read everything (it must, to analyse). Details in [docs/benchmark.md](docs/benchmark.md#6-security-measures).

---

## Project layout and docs

```
apps/client/          React app (DESIGN.md: the design system; AGENTS.md: conventions)
apps/server/          FastAPI API
  sql/                schema, queries (sqlc) and migrations
  src/app/            modules: contracts (pipeline, compliance), legal (corpus), chat, copilot, collab, security…
  evals/              the AI benchmark
  tests/              backend tests
tools/lawscraper/     builds the law corpus from the official publishers
docs/                 PRD.md, DEPLOY.md, encryption.md, benchmark.md, ai.md (the AI pipelines)
```

- [docs/PRD.md](docs/PRD.md): what the product must do (functional and security requirements).
- [docs/DEPLOY.md](docs/DEPLOY.md): the server, the tunnel, CI/CD.
- [docs/encryption.md](docs/encryption.md): keys, rotation and the incident runbook.
- [docs/benchmark.md](docs/benchmark.md): architecture rationale, design system, benchmark and security in depth.
- [docs/ai.md](docs/ai.md): every AI pipeline with sequence diagrams, and how they were made fast.
