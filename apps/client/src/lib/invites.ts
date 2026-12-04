import type { InviteResult } from "@/actions/organizations";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Reads what was typed or pasted ("a@x.dz, b@x.dz"): the new valid emails, lowercased, and the parts that aren't emails. */
export function parseEmails(input: string, existing: string[]): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const part of input.split(/[\s,;]+/)) {
    const email = part.trim().toLowerCase();
    if (!email) continue;
    if (!EMAIL.test(email)) invalid.push(part.trim());
    else if (!existing.includes(email) && !valid.includes(email)) valid.push(email);
  }
  return { valid, invalid };
}

const SKIPPED: Partial<Record<InviteResult["status"], string>> = {
  already_member: "already in an organisation",
  already_invited: "already invited",
};

/** What the invite did, for toasts: `done` ("2 invited, 1 added") and `skipped` (who, and why), each null when empty. */
export function summarizeInvites(results: InviteResult[]): { done: string | null; skipped: string | null } {
  const count = (status: InviteResult["status"]) => results.filter((r) => r.status === status).length;
  const invited = count("invited");
  const added = count("added");
  const done = [invited > 0 && `${invited} invited`, added > 0 && `${added} added to the team`]
    .filter(Boolean)
    .join(", ");
  const skipped = results
    .filter((r) => SKIPPED[r.status])
    .map((r) => `${r.email} (${SKIPPED[r.status]})`)
    .join(", ");
  return { done: done || null, skipped: skipped ? `Skipped ${skipped}` : null };
}
