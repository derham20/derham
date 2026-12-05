# Derham — Product Requirements Document

| | |
|---|---|
| **Product** | Derham — contract intelligence platform: upload, analyse, check against policy, review, approve and sign contracts |
| **Document status** | Draft v2.1. Rewritten to match the frontend in `apps/client`, which is the source of truth. v2.1 adds the Algerian law corpus, pgvector and the grounded policies and chat |
| **Date** | 4 December 2026 |
| **Context** | Kodikos 3.0 hackathon, Open Founder Track (Wildcard). 36-hour sprint, main branch frozen Saturday 5 December 2026 at 08:00 |
| **First market** | Algerian organisations: financial institutions, legal departments, corporate procurement and government entities |
| **Contracts** | Algerian contracts: governed by Algerian law, amounts in Algerian dinars (DZD). Contract text may be English, French or Arabic |
| **Product language** | English first. The interface, the AI output and this document are in English. Other UI languages come later |
| **Build status** | The frontend is built. Auth, contracts and the pipeline jobs, policies, AI chat and the AI health check run on the backend (`apps/server`); the other domains still use the in-memory mock (`src/actions/mock-data.ts`). This PRD is the contract the backend must satisfy |

**Rule for this document.** When the PRD and the frontend disagree, the frontend wins and the PRD is updated. Requirement IDs (`FR-…`) are the ones already cited in frontend code comments.

---

## Problem Statement

Algerian organisations still review contracts as files. A PDF or Word file, often a scanned paper copy, goes around by email. Legal, finance and procurement each read the whole thing to find the few clauses that concern them.

| # | Pain | What happens today |
|---|---|---|
| 1 | **Hours lost to manual review** | Legal and ops teams spend days combing through PDFs to find a single clause. |
| 2 | **Risky terms hide in plain sight** | Payment terms, liability caps, termination and data clauses that break internal rules are missed. |
| 3 | **Compliance gaps surface too late** | Nobody checks the contract against the company's own policies and Algerian rules until after signature. |
| 4 | **Scattered collaboration** | Comments, approvals and versions live in email threads. Nobody knows which version is current or who approved what. |
| 5 | **No proof** | There is no reliable record of who changed, approved or signed what, and when. |

---

## Goals

1. **Readable in minutes.** An uploaded or scanned contract is split into clauses with a summary, a compliance score and findings.
2. **Checked against your policies.** Every contract is checked against the organisation's own policy library (Algerian rules first), and each finding names the clause and the policy behind it.
3. **One workflow from draft to signature.** Draft → under review → approved → signed, with a named reviewer and a drawn signature.
4. **Collaboration on the contract itself.** Comments per clause, live co-editing, notifications.
5. **Tamper-evident history.** Every version and every action is recorded and can be verified and exported.
6. **Truthful AI.** The UI only shows what the backend actually produced. A failure looks like a failure, with a retry.

---

## Users and roles

Users sign up with email and password, create or join one **organisation**, and invite teammates by email.

| Org role | Can do |
|---|---|
| **owner** | Everything, including approving a contract, managing members and invites (invite, change role, remove, cancel an invite), choosing who works on each contract, organisation settings, integrations, and purging the activity log. Sees every contract of the organisation. An organisation always keeps at least one owner. The creator of the organisation is its first owner. Nobody changes their own role |
| **legal** | Everything a member can do. In review (planned, not enforced yet): edit the contract, request changes, approve or reject |
| **member** | Upload, write, edit and analyse contracts, comment, submit for review, manage policies, on the contracts they can open (FR-ACC-01) |

**FR-ACC-01 Contract access.** Owners see every contract. Anyone else sees the contracts they uploaded and the ones an owner assigned to them (**Share** on the contract page; the contracts list shows owners who has each one). Being assigned sends a notification; being taken off removes access at once. Out of reach answers 404, the same as a contract that doesn't exist, and the rule holds everywhere a contract can be reached: the list and stats, every per-contract action, live co-editing, the home changes feed, and the AI chat's contract tools. An assignee works on a contract but only an owner or its uploader can delete it. Leaving the organisation drops one's assignments there.

Approval of a contract (`under_review → approved`) requires **owner** for now (`requiresAdmin` in `contract-action-bar.tsx`). The review rights of **legal** come next. The assigned reviewer records their decision in the approval panel. The backend must enforce every permission. The UI hiding a button is not enough.

---

## Screens (what the frontend has)

| Route | Screen | What it does |
|---|---|---|
| `/` | Landing | Hero, problem, features, how it works, use cases, tech stack, call to action |
| `/register`, `/login` | Auth | Email + password. Cookie session |
| `/onboarding` | Onboarding | Create the organisation, invite teammates (skipped when joining via an invite) |
| `/dashboard` | Dashboard | Stats (total, pending, completed, discarded, untreated), quick actions (upload, scan, write from scratch), recent contracts |
| `/contracts` | Contracts list | Filter by status, sort, search |
| `/contracts/create` | New contract | Choose upload, scan or write |
| `/contracts/create/upload` | Upload / scan | Drop a PDF, DOCX, TXT or image file, or photograph pages (assembled into a PDF in the browser). Shows the processing stepper |
| `/contracts/create/write` | Write | Markdown editor with templates and AI clause suggestions |
| `/contracts/:id` | Contract detail | Action bar (status, one main action), compliance verdict (score, AI recommendation and summary, findings by severity, missing clauses), the contract as a document beside a rail with **Findings**, **Comments** and **History** (activity and versions). **Edit** is a mode (`?mode=edit`). Live processing screen while a job runs, and a "processing stopped" screen with retry |
| `/policies` | Policies | Your policy library: create, edit, import from the shared pool, discover from the web, change status |
| `/ai-chat` | AI chat | Streaming chat about your contracts, policies and Algerian law, optionally scoped to one contract (`?contract=`), with suggested questions. A rail lists your saved chats (open, rename, delete, new chat); the open chat is in the URL (`?thread=`). Stop ends an answer |
| `/settings` | Settings | Tabs: account (password, 2FA), notifications, preferences (language, timezone), contracts (default policy, approval workflow, retention), team, activity, integrations |
| `/profile` | Profile | Name, stats |

---

## Functional requirements

### Contracts and pipeline

- **FR-CON-01** Create a contract by uploading a file (PDF, DOCX, TXT, JPG, PNG, WEBP, HEIC), by scanned pages, or by writing Markdown. Scanned and image files go through OCR. Arabic and French text must survive OCR.
- **FR-CON-02** A contract has `file_name`, `category`, `content` (Markdown), `version`, `status`, `clauses`, `findings`, `metrics`, `compliance_score`, `executive_summary`, `recommendation`, and `signature` (see `ContractDocument` in `src/actions/contracts.ts`).
- **FR-CON-03** Edits use optimistic concurrency. Every save sends `expected_version`. A stale save returns **409** with `extra_details.current_version`, `current_content`, `current_name` and `current_category`, and the UI opens the conflict-resolution panel.
- **FR-PIPE-01** Processing has two stages run as background jobs: **extraction** (split into clauses, each with `clause_id`, `heading`, `text`, `level`, `type` and `confidence`) and **compliance check** (findings against the selected policies).
- **FR-PIPE-02** Jobs report progress (`pending | running | completed | failed`, `progress` 0–100, `stage_message`) as a stream that the UI can resume after a reload.
- **FR-PIPE-06** Each stage keeps its own state (`pending | running | done | failed | stale`) separate from the business status. Editing a clause marks compliance `stale`. `GET /contract/:id/treatment-status` returns both stages, `treated`, `next_action` and `active_job`.
- **FR-PIPE-08** "Treated" means both stages are `done`. It is never inferred from empty fields.
- **FR-PIPE-09** If a stage crashes (bad OCR, empty content, agent error), the contract goes to `processing_failed` with a retry. Nobody rejected it, so it is not shown as `rejected`.

### Compliance findings

- **FR-AI-01** A finding has a type (`policy_violation`, `missing_clause`, `weak_provision`, `legal_risk`, `financial_risk`, `red_flag`), a domain, a severity (`critical`→`info`), an impact, a confidence score, the affected clauses, the policy references, the remediation actions and the source agent.
- **FR-AI-02** Metrics: overall score, completeness score, counts by severity, domains analysed, missing critical clauses. Plus an executive summary and a recommendation.
- **FR-AI-07** "Regenerate clause" returns a proposed rewrite with its rationale and the findings it addresses. Nothing is saved until the user confirms.
- **FR-AI-08** The UI only shows findings the backend produced for that clause. It never shows an invented score or a local mock as AI output.
- **FR-AI-09** Clause suggestions in the writer stream a paragraph, then suggestions (title, action, tags, body, relevance score).
- **FR-AI-10** AI chat streams over SSE (`session`, `token`, `tool_call`, `error`, `done`) from `POST /chat/stream` (`{message, contract_id?, session_id?}`). Its engine has its own health check so chat can be disabled on its own. Answers are grounded in the Algerian law corpus (FR-LAW-02): the question is searched first, the model may search again or open an article by citation, it cites articles by label (`[Civil Code art. 106]`), and the answer ends with a ```` ```derham ```` `search_results` block listing the cited articles with their official links. The links come from the corpus, never from the model. The model also reads the org's contracts, clauses and policies through tools; at most 6 tool calls run per round, and the last round must answer.
- **FR-AI-12** Chats are saved on the server, per user and private to them. The first message creates the chat (the `session` event gives its id and title) and both sides of every turn are stored, an interrupted answer with what it had written. Sending `session_id` continues a chat: the model sees its last turns, and the chat keeps the contract it started with. `GET /chat/sessions`, `GET`/`PATCH` (rename)/`DELETE /chat/sessions/{id}`. Logging out clears the chats cached in the browser.
- **FR-AI-13** Contract copilot. A chat about a contract shows it beside the conversation (`/ai-chat`: history, chat, document), live: it is the shared co-editing document opened read-only. Asked to change, rewrite, add or remove text, the assistant calls `propose_edit` (replace, insert after, delete; the contract's exact words as target, checked against the document before anything is shown) and the user gets a card: a word-level before/after, the reason with its articles, Accept / Edit then accept / Reject, then Undo. Pending proposals are marked in the document with a ghost of the new words. Accepting (anyone who can open the contract, FR-ACC-01; never an approved or signed one) makes the assistant type the edit into the live document: the old words are erased and the new ones appear word by word, for everyone who has it open, then it is saved at once as a version by whoever accepted and the analysis re-runs. If the words changed since the proposal, it is marked out of date and nothing is written. Selecting text in the document offers Ask about this / Rewrite / Make it stricter / Translate. When an edit request is answered in prose instead of a proposal, the assistant is reminded once. Proposals are stored (`edit_proposals`) and come back with a reopened chat.
- **FR-AI-11** `GET /health/llm` reports provider, model, embedding model, and whether the LLM, the vector database (pgvector; the response keeps the client's field name `qdrant`) and the chat engine (`hermes`) are reachable. The UI disables AI features that are down. The check spends no tokens (model lists only) and is cached for 30 seconds.

### Policies

- **FR-POL-01** A policy has a name, **country** (default `Algeria`), a type, a description, a version, a status (`draft | active | archived | deleted`) and clauses (title, text, optional `numeric_limits` such as `{ max_days: 60 }`, `mandatory`).
- **FR-POL-02** Users have a personal library (`created_by`) and browse a shared pool filtered by country, type and text. Facets list the available countries and types.
- **FR-POL-03** Importing a pool policy creates a draft copy that keeps `source_policy_id`.
- **FR-POL-05** Web discovery drafts candidate policies, each with `source_url` and `source_title` so the user can check the source before bulk-adding them. Discovery searches Algerian sources first (laws, decrees, Bank of Algeria regulations). Today it covers Algeria only: `POST /templates/discover` searches the Algerian law corpus for the field, and every drafted clause rests on articles the search returned, with a "Legal basis" line built from those articles (a clause with no supporting article is dropped). Other countries get a clear 422.
- **FR-POL-06** The shared pool holds the Algerian seed policies. They are read-only (`shared: true`): a user imports a copy to change it. An edited copy keeps each clause's backend-only legal basis (`rule`).

### Algerian law corpus

- **FR-LAW-01** The corpus holds Algerian codes, laws, ordinances and decrees in French and Arabic, from the Ministry of Justice (droit.mjustice.gov.dz) and the Official Journal (joradp.dz), split into articles by `tools/lawscraper`: 17,939 articles from 115 texts, OCR included. Every article keeps its official PDF link and, where known, its page.
- **FR-LAW-02** Articles live in Postgres (`legal_articles`) with a pgvector embedding (NVIDIA `nemotron-3.5-embed-1b`, 1024 dimensions) and French/Arabic full text. Search is hybrid: meaning and exact legal terms, fused by rank. When the embedding service is down, search falls back to full text and keeps working.
- **FR-LAW-03** `make seed-law` loads the corpus and the seed policies, then embeds new articles in priority order (contract laws first). Vectors are cached by content hash, so a database reset never pays for the same text twice.
- **FR-LAW-04** The compliance pipeline reads the law through `search_law()` in `modules/legal/service.py`.

### Review, approval and signature

- **FR-WF-01** Business status: `draft → under_review → approved | rejected`, `rejected → under_review`, `approved → signed`. `processing_failed` is set only by the pipeline.
- **FR-WF-02** One reviewer is assigned per contract. Their decision is `approved` or `changes_requested`, with an optional comment. The sidebar shows the user's count of pending reviews.
- **FR-SIGN-01** Signing requires a drawn signature. `signature` (image, signer, timestamp) cannot be changed once set.
- **FR-EXP-01** Export the contract as PDF.

### Collaboration

- **FR-COL-01** Comments on a contract, optionally tied to a clause. Comments can be resolved or deleted.
- **FR-COL-02** Live co-editing of the contract text with Yjs over WebSocket, with presence. Connection states: `connecting | live | reconnecting | denied | closed`.
- **FR-NOT-01** In-app notifications, live: each one is saved and pushed at once over a WebSocket (`/notifications/ws`, signed in by the session cookie) into the bell, with a toast; the bell keeps an unread count and mark read/all. A notification is announced with `pg_notify` in the transaction that saves it, so it only reaches anyone if what it describes was committed; every server process listens once, so it works with several. A dropped socket reconnects with backoff and re-reads the inbox. Sent for: a reading or compliance check you started that is done or stopped (*contract updates*); a contract sent for your review, and approve/reject/sign decisions on contracts you uploaded (*approval requests*); a policy a teammate publishes, and your policy discovery results (*policy changes*); being added, removed or given a new role, and (owners) an invitee joining (always sent). Nobody is notified of their own action. Preferences turn the three groups off; weekly summary is not available yet.
- **FR-NOT-02** Inviting teammates sends email over SMTP (settings in `.env`; off while `SMTP_HOST` is empty). Someone with no account gets an invitation to create one with the invited address (they join on sign-up); someone with an account gets a "you were added" email. Mail goes out after the invite is saved and never fails it: a send error is logged. `make mail-test TO=…` checks the settings.

### Audit

- **FR-AUD-01** Every action is written to an activity log (`actor_id`, `action_type` such as `contract.uploaded`, target, metadata, time). The log is filterable by actor, action, target and date, and paginated.
- **FR-AUD-02** Every save creates a version entry computed by the backend (content hash, author, lines added/removed, changed fields).
- **FR-AUD-03** The log is hash-chained. `verify` returns `valid`, `broken_at`, `checked` and a plain statement of the guarantee. Admins export it as CSV and can purge entries before a date (per the retention setting).

### Data protection
- **FR-SEC-01** Contracts are encrypted at rest: their text, formatted document, clauses, findings, profile and analysis, every kept version, review notes, chat titles and messages, and uploaded files. A database dump, a backup or the object store shows only ciphertext (AES-256-GCM, each value bound to its organisation, table and column). File names, statuses and dates stay readable so lists can sort.
- **FR-SEC-02** Each organisation has its own data key, stored only wrapped by a master key that lives in the server's environment (`MASTER_KEYS`), never in the database, git or backups. Each file has its own key, wrapped by its organisation's key.
- **FR-SEC-03** Keys rotate without downtime: a new master key re-wraps the organisation keys; a new organisation key re-seals that organisation's data in batches, never overwriting an edit made meanwhile. Retired keys are kept until old backups expire, then destroyed. Every rotation is in the activity log. See [encryption.md](encryption.md).
- **FR-SEC-04** Redis holds no contract and no usable session: AI answers and job state are sealed, sessions are stored by a hash of their token, and logs never quote a contract.
- **FR-SEC-05** Requests are rate limited per caller (its session, or its address when signed out): a general limit on every request, and tighter ones on sign-in (per address, whatever the email), sign-up, password changes, invitations, the AI chat, AI analyses and uploads. Over a limit the API answers 429 with Retry-After; if Redis is down, requests go through.

### Settings and integrations

- **FR-SET-01** User settings: language (default `en`) and timezone (default should be `Africa/Algiers`). Org settings: default policy, approval workflow, retention days.
- **FR-INT-01** Outgoing webhook with a URL, a secret and events `contract.approved` and `compliance.completed`. Each delivery is logged with retries.
- **FR-INT-02** HubSpot OAuth connect, disconnect and per-contract sync.

### UI rules

- **FR-UI-05** No dead buttons. Anything unavailable is disabled with a tooltip. Every query has loading, error-with-retry and empty states.
- **FR-UI-06** Errors use the shape `{ "error": { "message", "code", "extra_details"? } }`.

---

## Algerian context

- Default policy country is **Algeria**. Seed policies cover Algerian rules that apply to commercial contracts, for example payment terms, the governing law and jurisdiction, data protection under Law 18-07, and public procurement rules for government buyers. Today the shared pool has 13 Algerian seed policies with 153 rules: contract validity (Civil Code), commercial contracts, employment, consumer protection and abusive clauses, e-commerce and e-signature, data protection (Law 18-07), public procurement (Law 23-12), real estate and notarial acts, insurance, banking, competition, arbitration and family-law capacity. Each rule cites its articles with official links. They are drafts written from the texts and need a lawyer's review before anyone relies on them.
- Amounts are read and shown in **DZD**. Contracts in other currencies are flagged.
- Contract text may be French or Arabic. Extraction and findings work on that text, and output is written in English.

---

## Product principles

1. **People decide.** AI proposes, classifies and points. It never approves, rejects or signs.
2. **Show only real output.** The UI never displays a score, finding or "treated" state the backend did not return.
3. **A failure looks like a failure.** Errors and stopped processing come with a retry, never an empty result.
4. **Vigilance, not verdict.** Findings support a decision. They are not legal advice.
5. **Every action leaves a trace** in the activity log and the version history.

---

## Not in the current product

These were in the v1 PRD. The frontend does not have them, so they are out of scope until the frontend adds them:

- The commitment register (owners, due dates, alerts, renewal decisions)
- Per-clause, per-domain validation with locks, and targeted re-validation
- A clause-by-clause change view between versions with material/cosmetic triage
- Incident log, reference clauses and playbook
- KPI page and personal inbox
- Persona switching without login, and the demo clock
- The seven-tab contract page (Summary, Document, Changes, Validation, Findings, Commitments, Activity)
