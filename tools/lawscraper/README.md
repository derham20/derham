# Algerian law corpus

Builds an article-level database of Algerian legislation (Arabic + French) and a layer of structured
rules for a contract-validity checker.

- What the law says and how it maps onto checks: [docs/LEGAL_MAP.md](docs/LEGAL_MAP.md)
- How the app uses it (Postgres + pgvector + Qwen embeddings): [docs/APP_INTEGRATION.md](docs/APP_INTEGRATION.md)
- The rules and their format: [rules/](rules/) ([vocabulary](rules/vocabulary.md))

## In Derham

Derham does not run this tool at startup. It reads the export this tool writes:

```sh
# from this folder, once data/ holds the parsed corpus (data/ is not committed: 200 MB of PDFs and text)
.venv/bin/python -m lawscraper export-derham ../../apps/server/seed/legal
# then, from the repo root: load into Postgres, seed the policies, embed what is new
make seed-law
```

`export-derham` writes `legal_articles.jsonl.gz` (one line per article, with its official PDF link) and
`policies.json` (the rules below as 13 Algerian seed policies, each rule citing its articles). The server side is
`apps/server/src/app/modules/legal/` (search) and `seed.py` (load + embed). The `pg-*`, `embed` and `rules-load`
commands below are the standalone setup from before Derham (Qwen embeddings); Derham uses NVIDIA embeddings.

## Sources

- `droit.mjustice.gov.dz`, the Ministry of Justice law portal: codes plus their amending and implementing
  texts. Its robots.txt asks for a 10 s crawl delay, which every request respects (~6 PDFs per minute).
- `joradp.dz`, the Journal officiel, for texts the portal lacks (`lawscraper/registry.py: JORADP_ISSUES`).
  The issue PDF is downloaded and the wanted law is sliced out of it.

## Run

```sh
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m lawscraper crawl               # catalog (~10 min)
.venv/bin/python -m lawscraper coverage            # which contract-relevant texts exist
.venv/bin/python -m lawscraper download --minutes 30   # most useful first: contract law, decrees, case law, ...
.venv/bin/python -m lawscraper jo                  # Journal officiel issues for the missing laws
.venv/bin/python -m lawscraper extract             # text layer -> data/text/
.venv/bin/python -m lawscraper ocr                 # scans and unreadable Arabic fonts (tesseract ara/fra)
.venv/bin/python -m lawscraper parse               # -> articles table in data/corpus.sqlite
.venv/bin/python -m lawscraper rules-check         # every rule's citations exist in the corpus
.venv/bin/python -m lawscraper pg-init && .venv/bin/python -m lawscraper pg-load && .venv/bin/python -m lawscraper embed
.venv/bin/python -m lawscraper rules-load
```

Every step is resumable and only does what is left. `stats` shows counts. Logs go to `data/logs/`.

## Known limits

- **OCR quality.** Scans from the 1970s–90s OCR with some noise. Two-column Arabic Journal officiel issues
  lose digits in titles, so Arabic slices from those issues are only kept when their numbering starts at
  article 1. The French version is the structural reference.
- **Old Arabic PDFs** (~2007) use a broken font. Extraction repairs ك and drops justification glyphs, but
  some words stay split (quality `legacy_arabic_font`).
- **Portal PDFs are cut out of Journal officiel pages**, so many start with the end of the previous text
  and end with the start of the next one. `parse` keeps only the document's own articles, using the
  enacting formula ("Promulgue la loi dont la teneur suit :", "Décrète :") as the boundary. Where the title
  of the document's own text cannot be read (some Arabic scans), its articles are kept as they are.
- **Two-column layout** sometimes moves a paragraph into the neighbouring article (e.g. law 04-02 art. 29,
  items 6°-8°, appear under art. 23). The rules' `notes` flag the cases found.
- **Mislabelled portal PDFs** are corrected in `registry.py: KEY_FIXES` (the portal's "loi 09-03" is the
  2009 road-traffic ordinance; the consumer-protection law 09-03 comes from the Journal officiel).
- **Consolidated codes date from 2007.** Later amendments are separate texts (role `amends`), not yet merged
  into the consolidated article text. The checker must look at both (see APP_INTEGRATION.md §2).
- **Rules are drafts** (`review_status: draft`). They were written from the corpus text and every citation is
  machine-checked, but an Algerian lawyer should review them before the app relies on them.
