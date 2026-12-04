# Rules vocabulary

Every rule file in this folder (`*.json`) is a list of rules in this shape:

```json
{
  "rule_id": "civil.form.lease_written",
  "area": "general",
  "title": "Lease must be written with a certain date",
  "applies_to": {"contract_types": ["bail"], "parties": [], "features": [], "conditions": ""},
  "requirement": "What the law requires, in one or two sentences.",
  "check_hint": "What to look for in the contract text to decide.",
  "sanction": "nullite_absolue",
  "severity": "blocking",
  "basis": [{"text_key": "ordonnance:75-58", "article": "467 bis"}],
  "in_force_from": "2007-05-13",
  "in_force_to": null,
  "review_status": "draft",
  "notes": "Uncertainties, related articles, what a lawyer should confirm."
}
```

`basis.article` uses the French numbering as parsed ("54", "324 bis 1", "1er").
`python -m lawscraper rules-check` fails on any citation that is not in the corpus.

## contract_types

`any`, `vente`, `vente_immobiliere`, `echange`, `donation`, `bail`, `bail_habitation`,
`bail_commercial`, `bail_rural`, `societe`, `cession_parts_sociales`, `fonds_de_commerce`,
`location_gerance`, `pret`, `pret_a_usage`, `cautionnement`, `hypotheque`, `nantissement`, `mandat`,
`entreprise` (works, construction, services), `management`, `depot`, `transaction`, `assurance`,
`rente_viagere`, `jeu_pari`, `promesse`, `travail`, `consommation`, `vente_en_ligne`,
`marche_public`, `vente_sur_plans`, `promotion_immobiliere`, `arbitrage`, `prestation_services`,
`distribution`, `transport`, `franchise`

## parties

`particulier`, `commercant`, `agent_economique`, `consommateur`, `employeur`, `salarie`,
`personne_publique`, `mineur`, `incapable`, `etranger`, `banque`, `assureur`, `notaire`,
`promoteur`, `auto_entrepreneur`

## features

`adhesion` (standard form, not negotiated), `electronic`, `oral`, `penalty_clause`,
`liability_clause`, `resolution_clause`, `arbitration_clause`, `interest`, `arrhes`,
`non_compete`, `exclusivity`, `foreign_currency`, `price_revision`

## sanction

| value | meaning |
|---|---|
| `nullite_absolue` | the whole contract is void; anyone with an interest can invoke it, the judge raises it ex officio |
| `nullite_relative` | voidable at the request of the protected party only |
| `clause_nulle` | the clause is void, the rest of the contract stands (Code civil art. 104) |
| `inopposabilite` | valid between the parties, not enforceable against third parties |
| `requalification` | the judge treats the contract as another type (e.g. fixed-term to open-ended employment) |
| `preuve_impossible` | valid but cannot be proved by the means at hand |
| `sanction_administrative` / `sanction_penale` | fine or penalty; the contract itself may survive |
| `obligation` | a mandatory duty or clause whose absence is a breach, not a nullity |
| `information` | guidance for interpretation or the report |

## severity

`blocking` (contract void), `major` (voidable, or an important clause is void or missing),
`minor` (proof, opposability, formality), `info`.
