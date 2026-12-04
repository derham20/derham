from pathlib import Path

BASE = "https://droit.mjustice.gov.dz"
# The portal is served under two hostnames; we store everything under the .gov.dz one.
HOST_ALIASES = {"droit.mjustice.dz": "droit.mjustice.gov.dz"}
SEEDS = {"ar": f"{BASE}/ar", "fr": f"{BASE}/fr"}

# robots.txt of droit.mjustice.gov.dz asks for Crawl-delay: 10. Applied to every request,
# including the range requests used to resume dropped downloads.
CRAWL_DELAY = 10.0
USER_AGENT = "Mozilla/5.0 (compatible; AlgerianLawCorpus/0.1; honors robots.txt crawl-delay)"

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RAW = DATA / "raw"      # PDFs as downloaded
TEXT = DATA / "text"    # extracted + normalized text, one JSON per PDF
DB_PATH = DATA / "corpus.sqlite"
