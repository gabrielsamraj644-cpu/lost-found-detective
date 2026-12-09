/**
 * The reporter's own report list.
 *
 * Students have no account, so the only thing that ties them to a report is
 * the reference code they were shown. Keeping those codes in this browser is
 * enough to build a "My reports" view without a login, a cookie or a server
 * profile.
 */
const KEY = "lfd.references";
export const REFERENCES_CHANGED = "lfd:references";

/** Normalise so `rpt 7k2q9m` and `RPT-7K2Q9M` are stored the same way. */
export function normaliseReference(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length <= 3) return cleaned;
  return `${cleaned.slice(0, 3)}-${cleaned.slice(3)}`;
}

export function readReferences(): string[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((value) => normaliseReference(String(value)))
      .filter(Boolean)
      .filter((value, index, all) => all.indexOf(value) === index);
  } catch {
    return [];
  }
}

function writeReferences(list: string[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Private-mode storage can fail; the session still works, it just forgets.
  }
  window.dispatchEvent(new Event(REFERENCES_CHANGED));
}

export function rememberReference(reference: string): void {
  const next = normaliseReference(reference);
  if (!next) return;
  const current = readReferences();
  if (current.includes(next)) return;
  writeReferences([next, ...current].slice(0, 50));
}

export function forgetReference(reference: string): void {
  const wanted = normaliseReference(reference);
  writeReferences(readReferences().filter((value) => value !== wanted));
}
