const LOCAL_DOC_CONTRACT_PREFIX = "derham.wordAddin.docContract.";

export interface OfficeInitResult {
  isWordHost: boolean;
}

export async function bootstrapOffice(): Promise<OfficeInitResult> {
  if (typeof window === "undefined" || !window.Office?.onReady) {
    return { isWordHost: false };
  }
  try {
    const info = await Promise.race([
      window.Office.onReady(),
      new Promise<{ host: null }>((resolve) => setTimeout(() => resolve({ host: null }), 2500)),
    ]);
    return { isWordHost: info?.host === window.Office.HostType.Word };
  } catch {
    return { isWordHost: false };
  }
}

export function isWordHostAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.Office !== "undefined" &&
    typeof window.Word !== "undefined" &&
    window.Office.context?.host === window.Office.HostType.Word
  );
}

function filenameFromUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const cleaned = url.split("?")[0].split("#")[0];
    const segment = cleaned.split(/[\\/]/).pop();
    if (!segment) return null;
    const decoded = decodeURIComponent(segment).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

function hashKey(value: string): string {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export interface WordDocumentSnapshot {
  title: string;
  text: string;
  docKey: string;
}

// Unsaved documents have no URL, so they can't be told apart: they never use the localStorage link.
const UNSAVED_DOC_KEY = "unsaved";

function docKeyFor(docUrl: string): string {
  return docUrl ? `url:${hashKey(docUrl)}` : UNSAVED_DOC_KEY;
}

export async function readWordDocument(): Promise<WordDocumentSnapshot> {
  if (!isWordHostAvailable()) {
    throw new Error("Microsoft Word is not connected.");
  }

  return Word.run(async (context) => {
    const props = context.document.properties;
    const body = context.document.body;
    props.load("title");
    // body.text can still hold text deleted in Track Changes; the reviewed text is what the reader sees.
    const reviewed = Office.context.requirements.isSetSupported("WordApi", "1.4")
      ? body.getRange(Word.RangeLocation.whole).getReviewedText(Word.ChangeTrackingVersion.current)
      : null;
    if (!reviewed) body.load("text");
    await context.sync();

    const docUrl = Office.context?.document?.url ?? "";
    const rawTitle = props.title?.trim() || filenameFromUrl(docUrl) || "Untitled Word Document";
    const rawText = reviewed ? reviewed.value : body.text;
    const normalizedText = (rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();

    return { title: rawTitle, text: normalizedText, docKey: docKeyFor(docUrl) };
  });
}

export async function readDocumentTitleOnly(): Promise<{ title: string; docKey: string }> {
  if (!isWordHostAvailable()) {
    return { title: "Preview Contract", docKey: "preview" };
  }

  return Word.run(async (context) => {
    const props = context.document.properties;
    props.load("title");
    await context.sync();

    const docUrl = Office.context?.document?.url ?? "";
    const title = props.title?.trim() || filenameFromUrl(docUrl) || "Untitled Word Document";
    return { title, docKey: docKeyFor(docUrl) };
  });
}

export function getDocumentContractId(docKey: string): string | null {
  try {
    const fromSettings = Office.context?.document?.settings?.get("derhamContractId");
    if (typeof fromSettings === "string" && fromSettings.trim()) {
      return fromSettings.trim();
    }
  } catch {
    // Ignore when Office settings are unavailable.
  }

  if (docKey === UNSAVED_DOC_KEY) return null;
  try {
    const local = window.localStorage.getItem(`${LOCAL_DOC_CONTRACT_PREFIX}${docKey}`);
    return local || null;
  } catch {
    return null;
  }
}

export async function setDocumentContractId(contractId: string | null, docKey: string): Promise<void> {
  // An unsaved document keeps its link only in its own settings (see UNSAVED_DOC_KEY).
  if (docKey !== UNSAVED_DOC_KEY) {
    try {
      if (contractId) {
        window.localStorage.setItem(`${LOCAL_DOC_CONTRACT_PREFIX}${docKey}`, contractId);
      } else {
        window.localStorage.removeItem(`${LOCAL_DOC_CONTRACT_PREFIX}${docKey}`);
      }
    } catch {
      // Ignore storage quota / iframe restrictions.
    }
  }

  const settings = Office.context?.document?.settings;
  if (!settings) return;

  try {
    if (contractId) {
      settings.set("derhamContractId", contractId);
    } else {
      settings.remove("derhamContractId");
    }
    await new Promise<void>((resolve) => {
      settings.saveAsync(() => resolve());
    });
  } catch {
    // Ignore if document is read-only or host blocks settings persistence.
  }
}

/**
 * Word's body.search() rejects strings > 255 characters and cannot match across paragraph breaks.
 * Clamp each candidate line safely to <= 160 chars on word boundaries.
 */
function clampFragment(line: string, maxLen = 160): string {
  const clean = line.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(" ");
  return (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim();
}

function tailFragment(line: string, maxLen = 160): string {
  const clean = line.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(-maxLen);
  const firstSpace = slice.indexOf(" ");
  return (firstSpace > 0 && slice.length - firstSpace > 40 ? slice.slice(firstSpace + 1) : slice).trim();
}

function buildSearchCandidates(texts: Array<string | undefined>): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const add = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length < 3 || seen.has(trimmed)) return;
    seen.add(trimmed);
    candidates.push(trimmed);
  };

  for (const raw of texts) {
    if (!raw) continue;
    const lines = raw
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);

    // Prefer longer distinctive content lines first, then headings/short lines.
    const ordered = [...lines].sort((a, b) => {
      const aLong = a.length >= 20 ? 1 : 0;
      const bLong = b.length >= 20 ? 1 : 0;
      return bLong - aLong;
    });

    for (const line of ordered) {
      add(clampFragment(line, 160));
      if (line.length > 80) {
        add(clampFragment(line, 75));
      }
    }
  }

  return candidates;
}

async function searchWithFallback(
  context: Word.RequestContext,
  query: string
): Promise<Word.RangeCollection> {
  const body = context.document.body;
  try {
    const results = body.search(query, {
      matchCase: false,
      ignorePunct: true,
      ignoreSpace: true,
    });
    results.load("items");
    await context.sync();
    return results;
  } catch {
    // Fallback for hosts supporting only basic SearchOptions (WordApi 1.1).
    const results = body.search(query, { matchCase: false });
    results.load("items");
    await context.sync();
    return results;
  }
}

export async function searchAndSelectClause(input: {
  excerpt?: string;
  clauseText?: string;
  heading?: string;
}): Promise<{ found: boolean; reason?: string }> {
  if (!isWordHostAvailable()) {
    return { found: false, reason: "Open this add-in inside Microsoft Word to jump to clauses." };
  }

  const candidates = buildSearchCandidates([input.excerpt, input.clauseText, input.heading]);
  if (candidates.length === 0) {
    return { found: false, reason: "This finding is not tied to a specific text passage in the document." };
  }

  return Word.run(async (context) => {
    for (const query of candidates) {
      const results = await searchWithFallback(context, query);
      if (results.items.length > 0) {
        results.items[0].select(Word.SelectionMode.select);
        await context.sync();
        return { found: true };
      }
    }
    return {
      found: false,
      reason: "Could not find this exact clause in the document. It may have been edited since the last analysis.",
    };
  });
}

function getBoundaryFragments(sourceText: string): { start: string; end: string } | null {
  const lines = sourceText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (lines.length === 0) return null;
  const firstLine = lines[0];
  const lastLine = lines[lines.length - 1];
  const start = clampFragment(firstLine, 160);
  const end = lines.length === 1 && firstLine.length <= 160 ? start : tailFragment(lastLine, 160);
  return { start, end };
}

export async function replaceClauseInTrackChanges(input: {
  originalText: string;
  excerpt?: string;
  newText: string;
}): Promise<{ ok: boolean; reason?: string }> {
  if (!isWordHostAvailable()) {
    return { ok: false, reason: "Track Changes replacement requires Microsoft Word." };
  }

  const boundaries = getBoundaryFragments(input.originalText) ?? (input.excerpt ? getBoundaryFragments(input.excerpt) : null);
  if (!boundaries) {
    return { ok: false, reason: "No original clause text available to locate in Word." };
  }

  return Word.run(async (context) => {
    let startResults = await searchWithFallback(context, boundaries.start);
    if (startResults.items.length === 0 && boundaries.start.length > 75) {
      startResults = await searchWithFallback(context, clampFragment(boundaries.start, 75));
    }

    if (startResults.items.length === 0) {
      // Last attempt with excerpt if originalText failed due to heading mismatch.
      const excerptBounds = input.excerpt ? getBoundaryFragments(input.excerpt) : null;
      if (excerptBounds && excerptBounds.start !== boundaries.start) {
        startResults = await searchWithFallback(context, excerptBounds.start);
      }
    }

    if (startResults.items.length === 0) {
      return {
        ok: false,
        reason: "Could not locate the original clause in Word. Re-analyze the document if you edited it manually.",
      };
    }

    const startRange = startResults.items[0];
    let targetRange: Word.Range | null = startRange;

    if (boundaries.end && boundaries.end !== boundaries.start) {
      // The start fragment is only the clause's opening: without its end, a replace would leave the rest behind.
      targetRange = null;
      const endResults = await searchWithFallback(context, boundaries.end);
      if (endResults.items.length > 0) {
        try {
          const comparisons = endResults.items.map((candidate) => ({
            candidate,
            rel: startRange.compareLocationWith(candidate),
          }));
          await context.sync();

          const validEnd = comparisons.find(
            ({ rel }) =>
              rel.value === Word.LocationRelation.before ||
              rel.value === Word.LocationRelation.adjacentBefore ||
              rel.value === Word.LocationRelation.overlapsBefore ||
              rel.value === Word.LocationRelation.equal ||
              rel.value === Word.LocationRelation.inside ||
              rel.value === Word.LocationRelation.insideStart ||
              rel.value === Word.LocationRelation.insideEnd
          );

          if (validEnd) {
            targetRange = startRange.expandTo(validEnd.candidate);
          }
        } catch {
          // WordApi < 1.3 hosts do not support compareLocationWith; expand to the first match if single.
          if (endResults.items.length === 1) {
            targetRange = startRange.expandTo(endResults.items[0]);
          }
        }
      }
    }

    if (!targetRange) {
      return {
        ok: false,
        reason: "Found the start of this clause in Word but not its end, so nothing was changed. Re-analyze the document if you edited it manually.",
      };
    }

    const range = targetRange;
    await withTrackChanges(context, () => {
      range.insertText(input.newText, Word.InsertLocation.replace);
      range.select(Word.SelectionMode.select);
    });

    return { ok: true };
  });
}

/** Records `edit` as tracked revisions, then puts the document's own Track Changes setting back. */
async function withTrackChanges(context: Word.RequestContext, edit: () => void): Promise<void> {
  const doc = context.document;
  doc.load("changeTrackingMode");
  await context.sync();
  const previous = doc.changeTrackingMode;
  doc.changeTrackingMode = Word.ChangeTrackingMode.trackAll;
  edit();
  await context.sync();
  if (previous !== Word.ChangeTrackingMode.trackAll) {
    doc.changeTrackingMode = previous;
    await context.sync();
  }
}

export async function insertAtCursorTrackChanges(text: string): Promise<{ ok: boolean; reason?: string }> {
  if (!isWordHostAvailable()) {
    return { ok: false, reason: "Inserting into the document requires Microsoft Word." };
  }

  return Word.run(async (context) => {
    await withTrackChanges(context, () => {
      const inserted = context.document.getSelection().insertText(text, Word.InsertLocation.replace);
      inserted.select(Word.SelectionMode.select);
    });
    return { ok: true };
  });
}
