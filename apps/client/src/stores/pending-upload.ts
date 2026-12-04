/**
 * Files picked from a shortcut (e.g. the dashboard's "Upload Document" /
 * "Scan Document" buttons) before navigating to the upload page. The upload
 * page takes them once on arrival, so a refresh or back-navigation never
 * re-triggers processing.
 */
export type PendingUpload = { mode: "upload" | "scan"; files: File[] };

let pending: PendingUpload | null = null;

export function setPendingUpload(value: PendingUpload) {
  pending = value;
}

/** Returns (and clears) the pending files, only if they were picked for `mode`. */
export function takePendingUpload(mode: PendingUpload["mode"]): File[] | null {
  if (pending?.mode !== mode) return null;
  const { files } = pending;
  pending = null;
  return files;
}
