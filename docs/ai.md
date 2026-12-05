# Derham's AI: the pipelines, and how they were made fast

How each AI feature works, step by step, with sequence diagrams (Mermaid: GitHub renders them), and what was done
to make them fast and reliable. Code: `apps/server/src/app/modules/` (`contracts/pipeline.py`,
`contracts/compliance.py`, `contracts/key_facts.py`, `chat/service.py`, `copilot/`, `policies/discovery.py`),
the model client `core/llm.py`.

**Models: the provider is configuration, not code.** The model and the embeddings are reached through
OpenAI-compatible APIs set entirely in `.env` (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_FAST_MODEL`,
`EMBED_*`). The provider can be changed at any moment by editing those values and restarting the API: no code
changes. During development it has already moved between several providers.

For this **proof of concept we use external hosted providers**: Z.ai GLM for the language model (a **main** model,
`glm-5.4`, for legal judgement, and a **fast** one, `glm-5.3-flashx-legal`, for the many small calls) and NVIDIA
`nemotron-3.5-embed-1b` (1024 dimensions) for the embeddings of the law search. Hosted models gave us strong
Arabic and French models without running GPUs. A production deployment can point the same settings at a provider
under a no-retention agreement or at a self-hosted model (any server speaking the OpenAI API) with no code change;
changing the embeddings model means re-embedding the corpus once (`make seed-law`).

**Principles shared by every pipeline**

- *The model judges, code decides the frame.* What text a clause holds, which rules apply, which articles exist
  and which links are shown are decided by code; the model reads, matches and judges inside that frame.
- *Structured output.* Every call asks for JSON validated against a schema; an answer that doesn't fit is sent back
  once with the error, and lenient readers accept the shapes models actually write (a map instead of a list,
  numbers as strings, "violated" for non_compliant).
- *Untrusted text is data.* Contract text is cleaned and framed as data in every prompt
  ([security](benchmark.md#65-the-ai-protection-against-rag-poisoning)).
- *Fail small.* A failed call loses one clause or one step, reported as such, never the whole job.

---

## Contents

1. [Upload and extraction](#1-upload-and-extraction)
2. [Key facts and the knowledge base](#2-key-facts-and-the-knowledge-base)
3. [The compliance check](#3-the-compliance-check)
4. [After an edit: the incremental re-check](#4-after-an-edit-the-incremental-re-check)
5. [The legal assistant (agentic RAG)](#5-the-legal-assistant-agentic-rag)
6. [Edit proposals typed into the live document](#6-edit-proposals-typed-into-the-live-document)
7. [Clause redraft](#7-clause-redraft)
8. [Policy discovery](#8-policy-discovery)
9. [How time and speed were optimised](#9-how-time-and-speed-were-optimised)

---

## 1. Upload and extraction

The file becomes a formatted document (PDF and Word keep fonts, tables, logos and right-to-left Arabic; scans and
photos go through OCR), then the model reads it once to find where the clauses start, what kind of document it is,
and its profile (parties, international or not, governing law, currencies, features).

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant C as Client
    participant A as API
    participant J as Job (background)
    participant R as Redis
    participant M as Model
    participant D as PostgreSQL / files
    U->>C: Upload a contract (PDF, Word, scan…)
    C->>A: POST /contract/upload
    A->>D: Formatted document + original file (encrypted)
    C->>A: POST /contract/{id}/extract-clauses
    A->>R: Job created, lock on the contract
    A-->>C: 202 job id
    C->>A: GET /jobs/{id}/stream (Server-Sent Events)
    A->>J: Run extraction
    opt Scanned pages
        J->>M: OCR each page (transcribe, keep the structure in Markdown)
    end
    J->>M: Numbered text → clause starts, type, profile (fast model, low reasoning, cached)
    M-->>J: JSON: starts, document_type, profile
    J->>J: Cut the text at the starts (clauses are always the contract's own words)
    J->>J: Key facts (§2)
    J->>D: Clauses, type, profile, facts (encrypted)
    J->>R: Progress… done
    R-->>C: Live progress, then the results
```

**Why the model only marks starts.** Asking for clause *text* would let the model paraphrase or drop words; asking
where each clause starts and cutting the original there keeps every clause verbatim.

---

## 2. Key facts and the knowledge base

Each document type has its key fields (an employment contract: employer, employee, position, salary, start date,
probation, working hours, place of work, notice period, governing law…). The list grows by itself: the first time a
type is seen, the model researches what else a reviewer must find in it, and the answer is kept.

```mermaid
sequenceDiagram
    autonumber
    participant J as Extraction job
    participant K as Knowledge base (DB)
    participant M as Model
    J->>K: Fields for this document type
    alt Type never researched
        J->>M: What must a reviewer find in this kind of contract? (given the fields already listed)
        M-->>J: New fields
        J->>K: Keep them (researched once per type)
    end
    alt After an edit
        J->>J: Keep the facts outside edited clauses, only re-locate them
        J->>M: Find the fields in the edited clauses only
    else First read
        J->>M: Find each field in the numbered text: value + exact excerpt + line
    end
    M-->>J: Values and excerpts
    J->>J: Locate each excerpt in the text (tolerant of spacing) → start, end, clause
    J->>J: Drop overlaps and duplicates; new kinds of fact → knowledge base
```

The positions let the client highlight each fact in the document, one after the other, and jump to it from the
Key facts tab.

---

## 3. The compliance check

The heart of the product: every clause checked against the rules that apply to it, each verdict with its reason,
excerpt, fix and legal basis.

```mermaid
sequenceDiagram
    autonumber
    participant J as Compliance job
    participant P as Policies (DB)
    participant S as Security scan
    participant M as Model
    participant D as PostgreSQL
    J->>P: Organisation policies, else the built-in Algerian packs
    J->>J: Rule selection by code: scope (legal types, party kinds, features) vs the profile
    J->>S: Inspect the document: instructions aimed at an AI, hidden text
    J->>J: Reuse the verdicts of unchanged clauses (cache by clause text + context)
    par Routing, in batches of 6 clauses (fast model, low reasoning)
        J->>M: Which of these rules concern which clause?
        M-->>J: clause → rule ids
    and Whole-document routing
        J->>M: Which rules concern the document as a whole (what must be in it)?
        M-->>J: rule ids
    end
    par One call per clause, up to 8 at once (full reasoning, 4,096-token budget)
        J->>M: This clause + its rules + the document's context
        M-->>J: Verdicts: status, reason, excerpt, fix, confidence
    and Whole document
        J->>M: Document-level rules + the clause outline
        M-->>J: Verdicts (missing clauses…)
    end
    J->>J: Distrust flagged clauses (never "compliant" on the model's word)
    J->>J: Findings with legal basis; score weighted by severity; security findings first
    J->>M: Executive summary and recommendation (main model)
    J->>D: Findings, score, verdict cache (encrypted)
```

**Scoring.** Each applicable rule weighs by severity (blocking 5, major 3, minor 1); a partly met rule counts half;
the score is the share met. A document carrying AI-aimed text is capped at 50.

**Why per clause.** One prompt for a whole contract mixes clauses up and can't be traced; one call per clause ties
each finding to its clause and rule, runs in parallel, caches per clause, and a failure loses one clause only.

---

## 4. After an edit: the incremental re-check

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant A as API
    participant J as Jobs
    participant M as Model
    U->>A: Save an edit (or live co-editing saves a batch)
    A->>J: Extraction again
    J->>J: Carry the earlier clauses over: find each in the new text
    Note over J: unchanged clauses keep their exact text;<br/>edited text stays in its clause;<br/>a new section becomes a new clause
    J->>M: Profile and type (cached when the text is unchanged)
    J->>M: Key facts of the edited clauses only
    A->>J: Compliance check
    J->>J: Context unchanged? (type, legal types, party kinds, international, currencies, features, Algerian law)
    J->>J: Unchanged clauses: verdicts reused
    J->>M: Route and judge only the new or edited clauses + the whole-document rules
```

Two things made this work in practice: carrying clauses over instead of letting the model re-split (a re-split draws
slightly different boundaries, so no clause matched its saved verdicts), and fingerprinting only what decides a
verdict (a reworded party name in the re-read profile used to throw every verdict away).

---

## 5. The legal assistant (agentic RAG)

Retrieval first, then an agent loop with read-only tools, at most 4 rounds of up to 6 calls each.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant A as API (chat)
    participant L as Law search (pgvector + full text)
    participant M as Model
    participant T as Tools
    U->>A: Question (optionally about a contract)
    A->>L: Hybrid search on the question (8 articles)
    L-->>A: Articles, each with a label [Civil Code art. 106]
    A->>M: System rules + contract as fenced data + history + question + articles
    loop Up to 4 rounds
        M-->>A: Streamed text and/or tool calls
        A-->>U: Tokens as they come (Server-Sent Events)
        opt Tool calls (≤ 6 per round)
            A->>T: search_algerian_law · get_article · list_my_contracts · get_contract · search_clauses · search_policies · propose_edit
            T-->>A: Results (contract text fenced as data; access rules applied)
            A->>M: Tool results
        end
    end
    A->>A: Resolve the [labels] in the answer against the articles actually retrieved
    A-->>U: Sources block: title, official link (with page), excerpt
```

- **Hybrid search:** a vector search (meaning) and a full-text search (exact legal terms), each 30 candidates,
  fused by reciprocal rank; the same article in French and Arabic is kept once. If the embeddings service is down,
  search falls back to full text.
- **Citations can't be invented:** the answer cites labels; only labels of retrieved articles resolve, and the links
  are built from the corpus, never written by the model.
- **Bounded:** 4 rounds, 6 calls per round; the last round must answer from what it has and say what it couldn't check.

---

## 6. Edit proposals typed into the live document

The assistant never edits a contract itself: it proposes, a person decides, and the accepted edit is typed into the
live document where everyone editing sees it appear.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant M as Model (assistant)
    participant A as API
    participant E as Edits (copilot)
    participant Y as Live document (Yjs room)
    U->>M: "Make the notice period 30 days"
    M->>A: propose_edit(kind, target = the contract's exact words, new text, rationale)
    A->>E: Is the target in the contract word for word? Can the edit be applied?
    alt Misquoted
        E-->>M: "Copy the exact words and call again" (never shown to the user)
    else Valid
        E->>E: Save the proposal (pending, encrypted)
        E-->>U: A card: before / after, Accept or Reject
    end
    U->>A: Accept (optionally after editing the text)
    A->>E: Still applicable to the current version?
    alt Contract changed meanwhile
        E-->>U: 409: out of date, ask again
    else
        E->>Y: Type the edit live (≤ 40 steps, word by word)
        Y-->>U: Everyone in the document sees it appear
        E->>E: New version by whoever accepted; audit log entry
    end
```

Approved or signed contracts refuse proposals: their text can no longer change. An accepted edit can be undone.

---

## 7. Clause redraft

From a finding, **Fix** asks the model to redraft that one clause so it resolves its findings, in the clause's own
language and register. Nothing is saved until the user confirms.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant A as API
    participant M as Model
    U->>A: Fix (clause + its findings)
    A->>M: Clause (cleaned, as data) + findings → redraft only what they require
    M-->>A: New text, rationale, findings addressed
    A-->>U: Proposal side by side
    U->>A: Confirm → saved as a version, the clause re-checked
```

---

## 8. Policy discovery

Drafts a policy library for a field of business from the law corpus. Every clause rests on articles the search
returned; a clause the articles don't support is dropped, not guessed.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant J as Discovery job
    participant M as Model
    participant L as Law search
    U->>J: Field of business (e.g. Employment)
    J->>M: Search queries in French legal terms
    M-->>J: Up to 6 queries
    J->>L: Search each (10 hits), round-robin merge, one copy per article (≤ 24)
    J->>M: Draft up to 3 policies, each requirement citing article labels
    M-->>J: Drafts
    J->>J: Resolve each citation against the retrieved articles; unsupported requirements dropped
    J-->>U: Candidate policies with their legal basis and official links, to review
    U->>J: Add the chosen ones as drafts (published by a person)
```

---

## 9. How time and speed were optimised

### The starting point

A real 21-clause Arabic employment contract took **737 s (≈ 12 minutes)** for its first compliance check, and still
left 3 to 6 clauses unchecked. The logs showed why: the model is a reasoning model, and it spent its whole
8,192-token answer budget *thinking* on some calls, returning nothing after a minute; the retry did the same.

### What was done

| Change | Effect |
|---|---|
| **Low reasoning effort for mechanical steps** (splitting, routing, key facts) | 70 → 3 reasoning tokens on a sample call; these steps went from tens of seconds to a few |
| **Full reasoning only for legal verdicts**, with a **4,096-token budget** | Verdicts keep their quality; a runaway verdict stops at ~30 s instead of ~60 s |
| **Light retry when a call over-thinks** (empty answer at the token limit) | Answered in ~5 s instead of a second minute of reasoning, and the clause isn't lost |
| **Parallel calls**: routing in batches of 6, then one verdict call per clause, 8 at a time | The check takes about as long as its slowest few calls, not their sum |
| **Fast model** for the many small calls | Lower latency and cost where judgement isn't needed |
| **Rule selection by code** before the model | Fewer rules per prompt: shorter prompts, faster answers |
| **Model-answer cache** (Redis, 7 days, by the exact question) | A re-run, a retry or the same clause in another contract answers instantly |
| **Verdict cache by clause text** + a **stable context fingerprint** | After an edit only new or edited clauses are judged |
| **Clause carry-over** after an edit | Unchanged clauses keep their exact text, so their verdicts and facts are reused |
| **Key facts carried over** outside edited clauses | Only edited clauses are read again |
| **Lenient structured output** (maps, numbers, synonyms accepted) | Fewer failed calls and retries |
| **Backoff on the provider's rate limits** (Retry-After, else 2, 4, 8 s) and **at most 10 AI calls at once per server** | Concurrent analyses share the provider's limit instead of failing clauses with 429 |

### Measured

| | Before | After |
|---|---|---|
| First check, 21-clause Arabic contract | 737 s, 3–6 clauses unchecked | **188 s, every clause checked** |
| Re-check after editing one clause | the whole contract again | the edited clause(s) + whole-document rules |
| Over-thinking verdict | ~60 s, then lost | ~30 s, then a ~5 s light answer |
| Several analyses at once | clauses lost to 429s | waited out, nothing lost |

Benchmark (8 contracts of 6–10 clauses, cache cleared): a median **11 s** to read a contract and **63 s** to check
it, every planted violation caught ([benchmark.md](benchmark.md#5-results)).

### What would make it faster still

- Streaming each clause's verdict to the page as it lands (today the page fills when the check ends).
- Prompt caching at the provider for the long, repeated system prompts and rule lists.
- A smaller, fine-tuned model for routing, the most frequent call.
