# Algerian contract law: map for the validity checker

How Algerian law decides whether a contract is valid, and where each rule is in the texts the
scraper collects. Every Code civil article cited here was checked against the consolidated text
(SGG edition, 2007, which includes laws 05-10 of 2005 and 07-05 of 2007). Sector-law entries name the
text only. Their article numbers still need to be confirmed once those texts are parsed.

## 1. How the layers fit

| Layer | Text | Role for a contract |
|---|---|---|
| Constitution | Revised 2020, revised again by Law 26-04 of 26 March 2026 | Arabic is the official language. |
| **General law (droit commun)** | **Code civil**, Ordonnance 75-58 of 26 Sept 1975 | Applies to **every** contract unless a special law says otherwise. |
| Special laws | Code de commerce, labour law, consumer law, e-commerce, public procurement, insurance, real estate, … | Add conditions or override the general rules **for their sector** (the special law prevails over the general one). |
| Implementing texts | Décrets exécutifs / présidentiels, arrêtés | Mandatory clauses, model contracts, lists of abusive clauses, thresholds. |

Two rules frame every check:

- **Which version applies.** The law in force when the contract was concluded applies. The law has no
  retroactive effect (Code civil art. 2). The database therefore keeps each article's history, not just
  its current wording.
- **Which language is authentic.** The Journal officiel is published in Arabic and French. The Arabic
  text is the official one, and the French is a translation. The checker should cite the Arabic and use
  the French for parsing and cross-checks.

## 2. General validity conditions: Code civil, Livre II, Titre I, Chapitre II (art. 54–123)

| Condition | Articles | If missing or defective |
|---|---|---|
| **Consent**: offer and acceptance, essential terms agreed | 59–72 bis (59 formation, 65 essential terms, 70 adhesion, 71 promise to contract) | No contract was formed |
| Consent free of defects: error / fraud (dol) / duress / exploitation | 81–85 / 86–87 / 88–89 / 90–91 | **Relative nullity** (annulable): only the protected party can invoke it, it can be confirmed (art. 99–100), and it is time-barred after 5 years from discovery or end of duress (art. 101) |
| **Capacity**: majority at 19 (art. 40). Under 13, no discernment (art. 42). Limited capacity (art. 43) | 40–43, 78–79 (refers to the Code de la famille for minors and interdicts) | Relative nullity |
| **Object**: possible, lawful, determined or determinable. Future things are allowed; pacts on the succession of a living person are void | 92, 93, 94 | **Absolute nullity** (art. 93) |
| **Cause**: must exist and be lawful (presumed lawful, art. 98) | 97–98 (art. 96 is abrogated) | Absolute nullity |
| Effects of nullity | 102: absolute nullity can be invoked by anyone with an interest, the court can raise it on its own, it cannot be confirmed, 15-year limit. 103: restitution. 104: **partial nullity** (only the bad clause falls, unless it was decisive). 105: conversion into another contract | |

Rules on performance that the checker should flag:

- **106**: the contract is the law of the parties. **107**: good faith, and hardship (imprévision) lets
  the judge reduce an excessive obligation; any agreement to the contrary is void.
- **110**: in **adhesion contracts** the judge can modify or strike abusive (léonine) clauses, and a
  clause waiving this is void. **112**: doubt is resolved for the debtor, and obscure clauses never
  against the adhering party.
- **119–123**: termination for non-performance requires formal notice, even with a resolution clause
  (art. 120). Art. 123 sets the non-performance defence (exception d'inexécution).
- **178**: a party can exclude its liability, **except for fraud or gross fault**.
  **183–184**: penalty clauses are not due if there was no harm, and the judge can reduce them.

## 3. Form requirements: the most frequent cause of nullity in practice

| Contract | Required form | Article |
|---|---|---|
| Transfer of real estate or real-estate rights, of a fonds de commerce or any element of it, transfer of company shares, rural leases, commercial leases, management of a fonds (gérance) | **Authentic (notarial) act, on pain of nullity**, with the price paid into the notary's hands | 324 bis 1 |
| Formation or amendment of a company | Authentic act on pain of nullity, funds deposited with the notary | 324 bis 1 al. 2, **418** |
| Lease (bail) | **Written, with a certain date (date certaine), on pain of nullity** (added in 2007) | **467 bis** |
| Conventional mortgage | Authentic act | 883 |
| Promise to contract | Must state the essential terms and the time limit, and follows the form of the final contract | 71 |

Proof rules. These do not make a contract void, but they decide whether it can be proved:

- **333**: outside commercial matters, an obligation **over 100,000 DA** cannot be proved by witnesses.
- **323 bis / 323 ter**: electronic writing has the same force as paper if the author can be identified
  and integrity is guaranteed. **327**: electronic signature.
- **328**: a private agreement (acte sous seing privé) binds third parties on its date only once that
  date is certain (registration, etc.).

## 4. Content that is void outright (hard red flags)

- **454**: interest on a loan **between private individuals**: the clause is void (art. 455 covers banks).
- **612**: gambling and betting contracts are prohibited (except horse racing and the national sports betting).
- **92**: agreements on the succession of a living person.
- **93 / 97**: object or cause contrary to public order or morality.
- **178**: exclusion of liability for fraud or gross fault.

## 5. Named contracts in the Code civil (Livre II)

| Contract | Articles |
|---|---|
| Sale (vente) | 351–412 |
| Exchange (échange) | 413–415 |
| Company (société) | 416–449 |
| Consumer loan (prêt de consommation) | 450–458 |
| Settlement (transaction) | 459–466 |
| Lease (bail) | 467–507 bis 1 (the PDF has no articles 508–537) |
| Loan for use (prêt à usage) | 538–548 |
| Works / services (contrat d'entreprise) | 549–570 |
| Management contract (Law 89-01) | Chapter I bis, numbered from 1 in the PDF |
| Agency (mandat) | 571–589 |
| Deposit (dépôt) / sequestration (séquestre) | 590–601 / 602–611 |
| Gambling (jeux et paris) / life annuity (rente viagère) | 612 / 613–618 |
| Insurance (also Ordonnance 95-07) | 619–643 |
| Guarantee (cautionnement) | 644–673 |

## 6. The sector layer (special laws)

These add conditions on top of section 2 for their own contract types. The scraper's catalog shows which
ones the Ministry of Justice portal hosts. The rest come from the Journal officiel (JORADP).

| Area | Main text(s) | What it adds |
|---|---|---|
| Commercial | Code de commerce, Ord. 75-59 (amended by 93-08, 96-27, 05-02, 15-20, 22-09) | Commercial acts, sale, pledge and management of a fonds de commerce, commercial lease, company forms (SARL, SPA, SAS for startups since 2022), effets de commerce |
| Employment | Law 90-11 on employment relations (amended, most recently 22-16) | Open-ended contract as the default, limited cases for fixed-term, trial period, void clauses |
| Consumer | Law 09-03 (amended 2018). Law 04-02 on commercial practices. Décret exécutif 06-306 (essential elements and **list of abusive clauses**) | Mandatory information, abusive clauses |
| E-commerce | Law 18-05 | Required content of an online contract, pre-contract information |
| Electronic signature | Law 15-04 | Qualified electronic signature and certificates |
| Public procurement | Law 23-12 (general rules) and implementing texts | Award procedures, required clauses |
| Real estate development | Law 11-04 (sale on plans, VSP) and model-contract decrees | Notarial form, guarantees |
| Insurance | Ord. 95-07 | Policy content, mandatory insurance |
| Banking and credit | Law 23-09 (monetary and banking law) | Who may lend at interest, regulated operations |
| Competition | Ord. 03-03 | Anti-competitive agreements are void |
| Arbitration | Code of civil and administrative procedure (CPCA), Law 08-09 (amended 22-13) | Validity of arbitration clauses, limits for public entities |
| Personal data | Law 18-07 | Consent and processing clauses |
| Investment | Law 22-18 and its 2022 decrees | Investment regimes |
| Family | Code de la famille, Law 84-11 | Capacity, guardianship, marriage contract, donation |

## 7. What this means for the app

The scraped text is the *evidence*. The AI also needs a **rules layer** built from it:

```
rule_id        civil.form.lease_written
applies_to     contract_type = bail (any sector)
requirement    written contract with a certain date
sanction       nullité (absolute)
basis          Code civil art. 467 bis (added by Law 07-05, 2007-05-13)
in_force       2007-05-13 →
check_hint     look for: written form, date, registration / certain date
```

The checker then runs these steps:

1. **Classify** the contract: its type (sale, lease, employment, …), its sector, the parties
   (business-to-business, consumer, employer-employee, public entity), the date, and the amount.
2. **Select the rules** for that classification: the general rules plus the matching special laws,
   using the versions in force on the contract date.
3. **Check each rule** against the contract, pulling the cited articles from the corpus so every finding
   quotes the law.
4. **Report** findings by severity: absolute nullity, relative nullity (annulable), unenforceable clause,
   missing mandatory clause, proof or opposability risk. The result is "issues found / none found against
   N rules", never a legal guarantee that the contract is valid. An Algerian lawyer should review the rules
   layer before production.
