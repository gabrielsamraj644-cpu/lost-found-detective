/**
 * Catalogue constants shared by the browser and the server.
 *
 * Deliberately dependency-free: the browser imports these values directly,
 * so anything here lands in the client bundle. Schemas and domain types stay
 * in `types.ts`, which is server-side and zod-aware.
 */

export const ITEM_KINDS = ["lost", "found"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const REPORT_STATUSES = ["open", "matched", "resolved"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** Canonical colour families so "maroon" and "dark red" compare equal. */
export const COLOR_FAMILIES = [
  "black",
  "white",
  "grey",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "brown",
  "gold",
  "silver",
  "multi",
] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number];

/** Item categories used for hard and soft filtering. */
export const CATEGORIES = [
  "id-card",
  "phone",
  "laptop",
  "bag",
  "wallet",
  "keys",
  "book",
  "clothing",
  "accessory",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];
