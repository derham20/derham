"""What kind of document a contract is, and which policies apply to it (not every law concerns every contract: an
employment contract answers to labour law, not to insurance or public-procurement law).

The analysis reads the type from the text (pipeline.EXTRACTION_PROMPT). The compliance check then uses only the
policies whose `policy_type` applies to that type, and tells the AI the type so it skips rules whose conditions don't
hold. A type it can't tell ("other"), and policies an organisation wrote itself, rule nothing out.
"""

from typing import Literal

DocumentType = Literal[
    "employment_contract", "service_agreement", "sale_or_supply", "distribution_or_franchise", "lease",
    "real_estate_sale", "loan_or_credit", "guarantee", "insurance", "nda", "partnership_or_shareholders",
    "public_procurement", "ecommerce_terms", "consumer_contract", "power_of_attorney", "purchase_order", "invoice",
    "quote", "other",
]

LABELS: dict[str, str] = {
    "employment_contract": "Employment contract", "service_agreement": "Service agreement",
    "sale_or_supply": "Sale / supply contract", "distribution_or_franchise": "Distribution / franchise",
    "lease": "Lease", "real_estate_sale": "Real estate sale", "loan_or_credit": "Loan / credit",
    "guarantee": "Guarantee", "insurance": "Insurance contract", "nda": "Non-disclosure agreement",
    "partnership_or_shareholders": "Partnership / shareholders' agreement", "public_procurement": "Public procurement",
    "ecommerce_terms": "E-commerce terms", "consumer_contract": "Consumer contract",
    "power_of_attorney": "Power of attorney", "purchase_order": "Purchase order", "invoice": "Invoice",
    "quote": "Quote", "other": "Other",
}

NOT_CONTRACTS = {"invoice", "quote"}  # commercial documents: the rules for forming contracts don't apply
CONTRACTS = set(LABELS) - NOT_CONTRACTS - {"other"}

# The seed library's policy types (seed/legal/policies.json) and the documents they concern.
APPLIES_TO: dict[str, set[str]] = {
    "Civil law": CONTRACTS,  # validity, consent, form: every contract
    "Dispute resolution": CONTRACTS,  # arbitration rules: any contract with an arbitration clause
    "Employment": {"employment_contract"},
    "Commercial": {"sale_or_supply", "service_agreement", "distribution_or_franchise", "partnership_or_shareholders",
                   "lease", "purchase_order", "invoice", "quote", "loan_or_credit", "guarantee"},
    "Consumer": {"consumer_contract", "ecommerce_terms", "sale_or_supply", "service_agreement", "insurance"},
    "E-commerce": {"ecommerce_terms", "consumer_contract"},
    "Data protection": {"employment_contract", "service_agreement", "ecommerce_terms", "consumer_contract", "nda",
                        "insurance", "loan_or_credit"},
    "Banking": {"loan_or_credit", "guarantee"},
    "Competition": {"distribution_or_franchise", "sale_or_supply", "partnership_or_shareholders"},
    "Public procurement": {"public_procurement"},
    "Insurance": {"insurance"},
    "Real estate": {"real_estate_sale", "lease"},
    "Family law": {"real_estate_sale", "guarantee", "power_of_attorney", "loan_or_credit"},
}


def applies(policy_type: str, document_type: str | None) -> bool:
    """Whether a policy of this type concerns a document of this type."""
    if not document_type or document_type == "other":
        return True  # the type is unknown: rule nothing out
    concerned = APPLIES_TO.get(policy_type)
    return concerned is None or document_type in concerned  # an org's own policy type: assume it applies


# The seed rules' own vocabulary (applies_to in seed/legal/policies.json): the legal kinds of contract, the kinds of
# party and the features a rule may require.
LegalType = Literal[
    "vente", "vente_immobiliere", "vente_sur_plans", "vente_en_ligne", "promotion_immobiliere", "fonds_de_commerce",
    "cession_parts_sociales", "societe", "bail", "bail_habitation", "bail_commercial", "bail_rural",
    "location_gerance", "echange", "donation", "hypotheque", "pret", "promesse", "mandat", "cautionnement",
    "nantissement", "jeu_pari", "entreprise", "assurance", "transaction", "transport", "consommation",
    "distribution", "franchise", "prestation_services", "travail", "arbitrage", "marche_public",
]
PartyKind = Literal[
    "particulier", "mineur", "incapable", "commercant", "consommateur", "agent_economique", "employeur", "salarie",
    "etranger", "personne_publique", "banque", "assureur", "promoteur", "notaire",
]
Feature = Literal[
    "oral", "electronic", "interest", "liability_clause", "penalty_clause", "adhesion", "resolution_clause",
    "arrhes", "arbitration_clause", "exclusivity", "price_revision",
]

# When a person chooses the document type, the legal kinds follow it (the analysis's own reading is set aside).
LEGAL_TYPES: dict[str, list[str]] = {
    "employment_contract": ["travail"], "service_agreement": ["prestation_services", "entreprise"],
    "sale_or_supply": ["vente"], "distribution_or_franchise": ["distribution", "franchise"],
    "lease": ["bail", "bail_habitation", "bail_commercial"], "real_estate_sale": ["vente_immobiliere"],
    "loan_or_credit": ["pret"], "guarantee": ["cautionnement", "nantissement", "hypotheque"],
    "insurance": ["assurance"], "nda": [], "partnership_or_shareholders": ["societe", "cession_parts_sociales"],
    "public_procurement": ["marche_public"], "ecommerce_terms": ["vente_en_ligne"],
    "consumer_contract": ["consommation"], "power_of_attorney": ["mandat"], "purchase_order": ["vente"],
    "invoice": [], "quote": [], "other": [],
}


# The facts that matter for each kind of document: read before the check (the context every clause is checked in)
# and shown first on the contract page. (key, label)
_PARTIES = [("parties", "Parties")]
_TERM = [("effective_date", "Effective date"), ("duration", "Duration"), ("termination", "Termination")]
_LAW = [("governing_law", "Governing law"), ("jurisdiction", "Disputes")]
KEY_FIELDS: dict[str, list[tuple[str, str]]] = {
    "employment_contract": [("employer", "Employer"), ("employee", "Employee"), ("position", "Position"),
                            ("salary", "Salary"), ("start_date", "Start date"), ("duration", "Duration"),
                            ("probation", "Probation"), ("working_hours", "Working hours"),
                            ("place_of_work", "Place of work"), ("notice_period", "Notice period"), *_LAW],
    "service_agreement": [*_PARTIES, ("services", "Services"), ("price", "Price"), ("payment_terms", "Payment terms"),
                          *_TERM, ("liability_cap", "Liability"), *_LAW],
    "sale_or_supply": [("seller", "Seller"), ("buyer", "Buyer"), ("goods", "Goods"), ("price", "Price"),
                       ("payment_terms", "Payment terms"), ("delivery", "Delivery"), ("warranty", "Warranty"), *_LAW],
    "distribution_or_franchise": [*_PARTIES, ("territory", "Territory"), ("exclusivity", "Exclusivity"),
                                  ("fees", "Fees"), *_TERM, *_LAW],
    "lease": [("lessor", "Lessor"), ("lessee", "Lessee"), ("property", "Property"), ("rent", "Rent"),
              ("deposit", "Deposit"), ("duration", "Duration"), ("permitted_use", "Use"), *_LAW],
    "real_estate_sale": [("seller", "Seller"), ("buyer", "Buyer"), ("property", "Property"), ("price", "Price"),
                         ("payment_terms", "Payment terms"), ("handover", "Handover"), ("notary", "Notary")],
    "loan_or_credit": [("lender", "Lender"), ("borrower", "Borrower"), ("amount", "Amount"),
                       ("interest", "Interest"), ("repayment", "Repayment"), ("security", "Security"), *_LAW],
    "guarantee": [("guarantor", "Guarantor"), ("creditor", "Creditor"), ("debtor", "Debtor"),
                  ("guaranteed_amount", "Amount guaranteed"), ("duration", "Duration")],
    "insurance": [("insurer", "Insurer"), ("insured", "Insured"), ("risks_covered", "Cover"),
                  ("premium", "Premium"), ("sum_insured", "Sum insured"), ("exclusions", "Exclusions"),
                  ("duration", "Duration")],
    "nda": [*_PARTIES, ("confidential_information", "Confidential information"), ("purpose", "Purpose"),
            ("duration", "Duration"), *_LAW],
    "partnership_or_shareholders": [*_PARTIES, ("company", "Company"), ("capital", "Capital"),
                                    ("shares", "Shares"), ("governance", "Governance"), ("transfer", "Share transfer")],
    "public_procurement": [("contracting_authority", "Contracting authority"), ("contractor", "Contractor"),
                           ("object", "Object"), ("amount", "Amount"), ("deadline", "Deadline"),
                           ("penalties", "Penalties"), ("guarantees", "Guarantees")],
    "ecommerce_terms": [("seller", "Seller"), ("goods_or_services", "Goods or services"), ("price", "Price"),
                        ("delivery", "Delivery"), ("withdrawal", "Withdrawal"), ("data", "Personal data")],
    "consumer_contract": [("seller", "Seller"), ("consumer", "Consumer"), ("goods_or_services", "Goods or services"),
                          ("price", "Price"), ("warranty", "Warranty"), ("withdrawal", "Withdrawal")],
    "power_of_attorney": [("principal", "Principal"), ("agent", "Agent"), ("powers", "Powers"),
                          ("duration", "Duration")],
    "purchase_order": [("buyer", "Buyer"), ("supplier", "Supplier"), ("order_number", "Order number"),
                       ("items", "Items"), ("total", "Total"), ("delivery", "Delivery"),
                       ("payment_terms", "Payment terms")],
    "invoice": [("seller", "Seller"), ("buyer", "Buyer"), ("invoice_number", "Invoice number"),
                ("invoice_date", "Date"), ("total", "Total"), ("tax", "Tax"), ("due_date", "Due date"),
                ("registration", "Trade register / tax IDs")],
    "quote": [("seller", "Seller"), ("buyer", "Buyer"), ("items", "Items"), ("total", "Total"),
              ("valid_until", "Valid until")],
    "other": [*_PARTIES, ("object", "Object"), ("amount", "Amount"), *_TERM, *_LAW],
}


def key_fields_prompt() -> str:
    """The key fields of every type, for the extraction call (it fills those of the type it reads)."""
    return "\n".join(f"  {t}: " + ", ".join(k for k, _ in fields) for t, fields in KEY_FIELDS.items())
