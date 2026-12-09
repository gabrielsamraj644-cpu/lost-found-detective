/**
 * The demo pair used by the seed script and by the Netlify Server entry.
 *
 * Keeping the fixtures in one place means the CLI seeder and the automatic
 * cold-start seeder can never drift apart.
 */
import type { ItemReport } from "./types.ts";

/** A report before the store gives it an id, timestamp and status. */
export type DemoReport = Omit<ItemReport, "id" | "createdAt" | "status" | "vision">;

export const DEMO_FOUND: DemoReport = {
  kind: "found",
  title: "Navy backpack found in the library",
  description:
    "Navy blue backpack with a grey front pocket and a broken zip on that pocket. Blue luggage tag on the left strap.",
  category: "bag",
  colors: ["Navy", "Grey"],
  brand: null,
  distinctiveMarks: ["broken zip", "blue luggage tag"],
  location: "Library, 2nd floor",
  occurredAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  photoUrl: null,
  reporterName: "Meera",
  reporterContact: "meera@college.edu",
};

export const DEMO_LOST: DemoReport = {
  kind: "lost",
  title: "Lost my navy backpack",
  description:
    "Navy canvas backpack, grey front pocket, the zip on the front pocket is broken. Blue luggage tag on the left strap.",
  category: "bag",
  colors: ["Navy", "Grey"],
  brand: null,
  distinctiveMarks: ["broken zip", "blue tag on strap"],
  location: "Library, 2nd floor",
  occurredAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  photoUrl: null,
  reporterName: "Aarav",
  reporterContact: "aarav@college.edu",
};

/** Answers that match the seeded persona, in the order the questions appear. */
export const DEMO_ANSWERS = [
  "Inside there was a black umbrella, a spiral notebook and a blue water bottle.",
  "The tag has my name and my hostel room number written on it in black ink.",
  "The front pocket was empty except for a small silver key.",
];
