import sqlite3

from .config import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS pages (
    url TEXT PRIMARY KEY, lang TEXT, title TEXT, fetched_at TEXT
);

-- One row per PDF. Same text in AR and FR = two rows sharing text_key.
CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY,
    url TEXT UNIQUE NOT NULL,
    lang TEXT NOT NULL,                 -- ar | fr
    title TEXT,
    text_key TEXT,                      -- e.g. ordonnance:75-58
    doc_type TEXT, number TEXT, sign_date TEXT, jo_number INTEGER, jo_year INTEGER,
    role TEXT,                          -- base | amends | implements | consolidated | corrigendum | related | standalone
    parent_key TEXT,                    -- text_key of the base text this one hangs off
    section TEXT, source_page TEXT, source_page_title TEXT,
    local_path TEXT, bytes INTEGER, sha256 TEXT, downloaded_at TEXT, download_error TEXT,
    pages INTEGER, chars INTEGER, needs_ocr INTEGER, text_path TEXT, text_quality TEXT, extracted_at TEXT,
    first_seen TEXT DEFAULT (datetime('now')), last_seen TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS documents_key ON documents(text_key);

CREATE TABLE IF NOT EXISTS articles (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,               -- order within the document
    num TEXT NOT NULL,                  -- "54", "324 bis 1", "1er"
    marker TEXT,                        -- "(Modifié)", "(Nouveau)", "(Abrogé)", ...
    status TEXT,                        -- original | modified | new | abrogated
    heading_path TEXT,                  -- "Livre II > Titre I > Chapitre II > Section II"
    text TEXT NOT NULL,
    footnotes TEXT,                     -- JSON list: amendment history notes found on the page
    page INTEGER,
    part_title TEXT,                    -- set when the PDF is a compilation: the embedded text's title
    part_key TEXT,                      -- and its text_key (e.g. loi:84-11 inside the Code civil PDF)
    UNIQUE(document_id, seq)
);
CREATE INDEX IF NOT EXISTS articles_num ON articles(num);
"""


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    # several pipeline steps run at once (downloads, OCR, parsing): WAL + busy timeout lets them share
    con = sqlite3.connect(DB_PATH, timeout=120)
    con.execute("PRAGMA journal_mode=WAL")
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.executescript(SCHEMA)
    return con


def upsert_document(con: sqlite3.Connection, e: dict):
    cols = ["url", "lang", "title", "text_key", "doc_type", "number", "sign_date", "jo_number",
            "jo_year", "role", "parent_key", "section", "source_page", "source_page_title"]
    con.execute(
        f"INSERT INTO documents ({','.join(cols)}) VALUES ({','.join('?' * len(cols))}) "
        f"ON CONFLICT(url) DO UPDATE SET last_seen = datetime('now'), "
        + ",".join(f"{c}=excluded.{c}" for c in cols[2:]),
        [e.get(c) for c in cols])
