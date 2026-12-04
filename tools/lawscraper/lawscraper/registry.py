"""Texts the contract checker needs, by area. `coverage` compares this list with the catalog
to show what the Ministry of Justice portal hosts and what must come from the Journal officiel."""

CONTRACT_TEXTS = [
    # key                              area            subject
    ("ordonnance:75-58",          "general",      "Code civil (obligations and contracts, named contracts)"),
    ("ordonnance:75-59",          "commercial",   "Code de commerce"),
    ("loi:22-09",                 "commercial",   "Code de commerce amendment (SAS / startups)"),
    ("loi:04-08",                 "commercial",   "Conditions for carrying on commercial activities"),
    ("loi:04-02",                 "consumer",     "Rules on commercial practices (abusive clauses)"),
    ("loi:09-03",                 "consumer",     "Consumer protection and fraud prevention"),
    ("decret_executif:06-306",    "consumer",     "Essential elements of contracts and abusive clauses"),
    ("loi:18-05",                 "e-commerce",   "Electronic commerce"),
    ("loi:15-04",                 "e-commerce",   "Electronic signature and certification"),
    ("loi:90-11",                 "employment",   "Employment relations"),
    ("loi:23-12",                 "public",       "General rules on public procurement"),
    ("loi:11-04",                 "real-estate",  "Real estate development (sale on plans)"),
    ("loi:06-02",                 "real-estate",  "Notary profession (authentic acts)"),
    ("ordonnance:75-74",          "real-estate",  "General land survey and land registration"),
    ("loi:90-25",                 "real-estate",  "Land orientation"),
    ("ordonnance:95-07",          "insurance",    "Insurance"),
    ("loi:23-09",                 "banking",      "Monetary and banking law"),
    ("ordonnance:03-03",          "competition",  "Competition"),
    ("loi:08-09",                 "procedure",    "Civil and administrative procedure (arbitration)"),
    ("loi:18-07",                 "data",         "Personal data protection"),
    ("loi:22-18",                 "investment",   "Investment"),
    ("loi:22-23",                 "business",     "Auto-entrepreneur status"),
    ("loi:84-11",                 "family",       "Code de la famille (capacity, donation)"),
    ("ordonnance:76-80",          "transport",    "Code maritime"),
]

# Journal officiel issue (year, number) for texts the portal lacks. Each was confirmed by finding the
# text's own title in that issue (text layer, or OCR for the scanned pre-2000 issues).
# French PDF: https://www.joradp.dz/FTP/jo-francais/{year}/F{year}{number:03d}.pdf
# Arabic PDF: https://www.joradp.dz/FTP/JO-ARABE/{year}/A{year}{number:03d}.pdf
JORADP_ISSUES = {
    "loi:18-05":        (2018, 28),
    "loi:15-04":        (2015, 6),
    "loi:11-04":        (2011, 14),
    "ordonnance:75-74": (1975, 92),   # scanned issue: needs OCR
    "loi:90-25":        (1990, 49),   # scanned issue: needs OCR
    "ordonnance:95-07": (1995, 13),   # scanned issue: needs OCR; amended since (e.g. law 06-04)
    "loi:22-23":        (2022, 85),
    # found missing while drafting the rules
    "loi:09-03":        (2009, 15),   # consumer protection (the portal's "09-03" is the road-traffic ordinance)
    "loi:06-04":        (2006, 15),   # amends insurance ordinance 95-07
    "loi:91-29":        (1991, 68),   # amends labour law 90-11 (portal FR link is 404)
    "ordonnance:96-21": (1996, 43),   # amends 90-11: fixed-term cases (portal FR link is 404)
    "ordonnance:97-02": (1997, 3),    # amends 90-11 (portal FR link is 404)
    "ordonnance:97-03": (1997, 3),    # legal working week
}

# The portal mislabels a few PDFs: url -> correct text_key
KEY_FIXES = {
    # titled "قانون رقم 09-03 مؤرخ 22 يوليو 2009": the road-traffic ordinance (parent 01-14), not the consumer law
    "https://droit.mjustice.gov.dz/sites/default/files/09-03.pdf": "ordonnance:09-03",
}
