# Derham — Product Requirements Document

| | |
|---|---|
| **Product** | Derham — contract lifecycle management built around commitments, not documents |
| **Document status** | Draft v1.0, awaiting approval |
| **Date** | 4 December 2026 |
| **Context** | Kodikos 3.0 hackathon, Open Founder Track (Wildcard). Problem Gate: PASS. 36-hour sprint, main branch frozen Saturday 5 December 2026 at 08:00 |
| **First market** | Software vendors (ECM and document-management publishers) managing long IT service contracts with large accounts |
| **Product language** | French user interface, French contracts. This PRD is written in English |
| **Build status** | Nothing is built yet. This document describes the target product. Every figure under "Success targets" is a target, not a measurement |

**How to read the priority tags.** All eight capabilities are in scope and none is ranked above another. The tags only say in which order things are built during the sprint:

- **P0 — demo spine.** Must work end to end in the live demo, on realistic synthetic data.
- **P1 — sprint target.** Built as soon as the spine is green. Each P1 item is a thin slice on top of the same shared base.
- **P2 — after the hackathon.** Specified here so the design leaves room for it. Not built during the sprint.

---

## Problem Statement

Organisations that sign long business contracts still manage them as documents: a Word or PDF file that travels by email between departments and between the two parties until someone signs it, after which it is filed. Discovery with executives and CTOs of ECM software vendors surfaced eight recurring pains.

| # | Pain | What happens today |
|---|---|---|
| 1 | **Collaboration** | Legal, commercial, technical and finance teams work on the same contract through email threads and file copies. Nobody is sure which version is current, who asked for what, or whether a remark was ever answered. |
| 2 | **Validation** | Each department must approve the clauses in its own domain. Approval is given by email on a whole file and is lost as soon as a new version arrives. When the counterparty sends back a modified draft, everyone re-reads everything or trusts that nothing important changed. A change made inside a clause that was already approved can go unnoticed until after signature. |
| 3 | **Review of long contracts** | A contract of 60 to 200 pages with annexes hides the few elements that matter: amounts, deadlines, penalties, liability caps, termination and renewal terms. Reviewers scroll for hours to find them. |
| 4 | **Incident memory** | Disputes, penalties paid and operational incidents caused by a clause are remembered by individuals, not by the organisation. The same harmful wording is signed again in the next contract. |
| 5 | **Clause reuse** | Clauses that were negotiated well in the past are not capitalised. Each new contract starts from an old file, and the company's preferred positions exist only in people's heads. |
| 6 | **Regulatory vigilance** | Laws and regulations change. Nobody can tell which contracts and which clauses a given text touches, so vigilance depends on the memory of the legal team. |
| 7 | **Dependency and consistency** | Clauses refer to each other, to definitions and to annexes. Changing one (an amount, a deadline, an article number) silently breaks another. |
| 8 | **Post-signature follow-up** | Once signed, the contract is archived. Deliverables, payment terms, penalties, notice periods and renewals are tracked in spreadsheets or not at all. Deadlines are missed and contracts renew tacitly. |

The discovery contact summarised the need in one sentence: *"passer d'une gestion du contrat en tant que document à une gestion du contrat en tant qu'ensemble d'engagements, d'obligations, de risques et de connaissances"* — move from managing the contract as a document to managing it as a set of commitments, obligations, risks and knowledge.

**Who lives with the problem**

| Actor | What they are trying to do | Where it hurts |
|---|---|---|
| **Contract Owner** (commercial lead or project manager who carries the deal) | Get the contract approved internally and signed without surprises | Chasing approvals by email, re-sending files, not knowing what the counterparty changed |
| **Legal counsel** | Check each clause against company rules and the law, and stand behind what is signed | Re-reading whole contracts at every round, no memory of past incidents, no link between a rule and the clause it covers |
| **Technical reviewer** | Confirm that service levels, deliverables and schedules are achievable | Receiving a 100-page file to check three articles, discovering changes after signature |
| **Finance reviewer** | Confirm amounts, payment terms, penalties, guarantees | Same as above, plus figures repeated in several places that stop matching |
| **Signatory** (executive) | Sign knowing what the company commits to and who approved what | Signing on trust, with no summary and no approval history |
| **Management** | Know whether commitments are kept and where the process is stuck | No numbers, only anecdotes |

**Why document tools do not solve it.** A document store answers "where is the file". An e-signature tool answers "who signed". Neither answers "which commitments did we take, who approved each of them, what changed since they approved, what is due next week, and what did we learn last time". Those questions need the contract broken down into clauses, commitments, deadlines, risks and knowledge, with the document kept as the source of proof.

---

## Goals

1. **Readable in minutes.** In a contract of 60 to 200 pages, every key element (amount, deadline, penalty, liability, termination, renewal) is reachable in two clicks, each one linked to the passage that proves it.
2. **Validation per clause, by the right people.** Each clause is routed to the roles concerned by its type, validated once, and locked.
3. **Re-validate only what changed.** When a new version arrives, Derham shows what changed, separates material changes from cosmetic ones, and reopens only the affected clauses for only the affected roles. No change to a validated clause can pass silently.
4. **A signed contract becomes a register of commitments.** Each commitment has an owner, a due date and a status. Alerts fire before deadlines. No contract renews tacitly without an explicit human decision.
5. **Knowledge compounds.** Company rules, reference clauses and past incidents are recorded once and applied to every new contract.
6. **Vigilance with proof.** Regulatory, consistency and risk points are raised with a citation the reader can check. The decision always stays with a person.
7. **One shared workspace.** Comments, mentions, tasks and presence happen on the contract itself, live, instead of in email.
8. **Every pain is measured.** Each capability has a KPI computed from real application events, and each KPI opens a list of actions to take.
9. **AI that is truthful and proven.** AI output beats a simple rule baseline on a labelled test set. AI failures are shown as failures. The product runs with a cloud model or fully on the local machine.
10. **A prototype judges can run.** Works end to end on realistic synthetic data, starts from the README in minutes, and is usable on desktop and mobile.

---

## Solution

Derham turns an imported contract into a structured object. The file (Word or PDF, including scanned pages) is read once and split into clauses. From there, everything attaches to the clause rather than to the file: its type, the commitments it creates, who must validate it, who did, what changed between versions, the comments, the findings, the deadlines. The original document stays visible at all times as the source of proof.

### What the user sees

A **contracts list** shows every contract with its status, counterparty, amount, next deadline and what is waiting for the current user.

A **contract page** has seven tabs:

| Tab | What it answers |
|---|---|
| **Summary** | What is this contract? Parties, amount, duration, key dates, liability cap, payment terms, renewal terms. Every value links to its source passage. |
| **Document** | The contract itself, as structured text or as original pages, with highlights by category, comments in the margin, and a heat map showing where the important content sits. |
| **Changes** | What changed between two versions, clause by clause, material changes first, with before and after. A "what changed for me" filter shows only the user's domain. |
| **Validation** | Who must validate which clause, who has, what is pending, plus the Legal rule checklist and the gate before signature. |
| **Findings** | Points of vigilance: deviations from company rules, similar past incidents, regulatory points, broken references. Each one cites its clause and its source. |
| **Commitments** | The register: who owes what to whom by when, with owners, due dates, status and alerts. |
| **Activity** | Everything that happened, by whom, when, on which version. Tamper-evident. |

An **inbox** lists what the current user must do: validations to give, mentions to answer, deadlines to handle.

A **knowledge area** holds the playbook (company rules and reference clauses), the incident log and the regulatory sources.

A **KPI page** shows one indicator per capability. Clicking an indicator opens the list of items behind it, each with an action.

### How the eight pains map to capabilities

| # | Pain | Capability | What the user gets | KPI |
|---|---|---|---|---|
| 1 | Collaboration | Shared live workspace | Comments on a text selection, @mentions, tasks, presence, live updates across browsers | Validation lead time and bottlenecks |
| 2 | Validation | Per-clause validation with lock and targeted re-validation | Routing by clause type, checklist, lock, reopening only on material change | Re-validation cycle time, silent-change guard |
| 3 | Long contracts | Assisted reading | Summary sheet, highlights, two-way links, heat map, semantic search | Review load |
| 4 | Incident memory | Incident log applied to new contracts | "A similar clause caused this incident" finding, rule created from an incident | Capitalisation |
| 5 | Clause reuse | Playbook and reference clauses | Preferred and fallback positions, one-click proposal of the reference wording | Capitalisation (reuse rate) |
| 6 | Regulatory vigilance | Vigilance points from verified sources | Cited points of vigilance, impact list when a source changes | Findings handled before signature |
| 7 | Dependency | Cross-reference map and consistency checks | "This change affects these clauses", broken references, mismatched figures | Findings handled before signature |
| 8 | Post-signature | Commitment register and follow-up | Deadlines, owners, alerts, renewal decision | Deadline compliance |

### The spine journey

This is the path the live demo follows. Every step uses the same underlying data.

1. The Contract Owner imports a 60-page service contract.
2. Derham reads it, splits it into clauses, classifies each clause, proposes the commitments and builds the summary sheet. Progress is visible while it works.
3. The Owner reads the summary, jumps to the passages that matter, and confirms or corrects the proposed commitments.
4. The Owner reviews the proposed routing (which roles validate which clauses), adjusts it, and launches validation.
5. Legal, Technical and Finance each see only their clauses. They comment, mention each other, tick the rule checklist, and approve. Approved clauses lock.
6. The counterparty sends back a modified version. The Owner imports it.
7. Derham aligns the two versions and lists the changes. Cosmetic changes keep their validations. A material change to a validated clause reopens it, only for the roles concerned. Each reviewer sees "what changed for me".
8. Reviewers re-validate the few reopened clauses. The Legal gate turns green. The Signatory receives a pre-signature summary and signs.
9. The contract becomes a register of commitments with owners and deadlines. Time moves forward (demo clock): alerts fire, a deadline is marked done, a renewal decision is requested. The KPI page shows what was saved and what is late.

### Roles and permissions

Five roles, six seeded fictional personas (the Reviewer role has one technical and one finance persona). There is no login: the user picks a persona, and each browser tab can act as a different persona so that two people can be shown working at the same time. Permissions are enforced by the application on every action, not only hidden in the interface.

| Action | Admin | Contract Owner | Legal | Reviewer | Signatory |
|---|:-:|:-:|:-:|:-:|:-:|
| Read contracts, findings, commitments, activity | ✓ | ✓ | ✓ | ✓ | ✓ |
| Comment, mention, propose wording | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create a contract, import a file or a new version | ✓ | ✓ | | | |
| Adjust routing and launch validation | | ✓ | | | |
| Decide a validation in the commercial domain | | ✓ | | | |
| Decide a validation in the legal domain | | | ✓ | | |
| Decide a validation in the technical or financial domain | | | | ✓ (own domain) | |
| Tick the rule checklist, open or override the Legal gate | | | ✓ | | |
| Reopen a validated clause manually (reason required) | | ✓ | ✓ | | |
| Confirm, edit or reject proposed commitments and deadlines | | ✓ | ✓ | | |
| Mark a commitment as done | | ✓ | | assigned owner | |
| Decide on a finding (accept, dismiss, convert to task) | | ✓ | ✓ | own domain | |
| Manage playbook rules, reference clauses, regulatory sources | ✓ | | ✓ | | |
| Log an incident | ✓ | ✓ | ✓ | ✓ | |
| Request signature | | ✓ | | | |
| Sign | | | | | ✓ |
| Decide on a renewal | | ✓ | | | ✓ |
| Change settings (model mode, routing matrix, labels, demo clock) | ✓ | | | | |
| Verify and export the activity log | ✓ | | ✓ | | |

### Contract lifecycle

A contract has one **business status**: `draft` → `in validation` → `validated` → `signed` → `closed`. The status is derived from facts (validations given, gate state, signature), never set by hand. Importing a new version that reopens validations moves a `validated` contract back to `in validation`.

Separately, each version has a **processing state** (queued, running with a step name and a percentage, done, failed). A failed processing never changes the business status.

### Product principles

These hold for every feature and are not negotiable.

1. **People decide.** AI proposes, classifies and points. It never validates a clause, never closes a finding, never marks a commitment as done, never signs.
2. **Every AI statement shows its proof.** A proposal carries the passage it comes from. If the cited passage cannot be found in the source text, the proposal is discarded.
3. **A failure looks like a failure.** If the model is unavailable, slow or returns something unusable, the user sees an error and a retry button. A failure is never shown as an empty result or as "nothing to report".
4. **Vigilance, not verdict.** Derham never states that a contract is compliant or non-compliant. It raises points of vigilance with their source. Findings are decision support, not legal opinion.
5. **When in doubt, reopen.** If Derham cannot tell whether a change is material, it treats it as material.
6. **Every number opens an action.** No KPI is shown without the list of items behind it and something to do about them.
7. **Nothing fake.** No button without an effect, no simulated feature, no hard-coded output. Demo data is clearly marked as fictional.

<!-- CONTINUE -->
