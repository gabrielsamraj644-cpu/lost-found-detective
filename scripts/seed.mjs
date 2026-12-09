/**
 * Seeds two demo reports so a reviewer can see a match immediately.
 *
 * Usage: npm run seed        (API must be running on PORT, default 8787)
 *
 * One report is "found" and carries a photo if one is available; the other is
 * "lost". They are written to describe the same backpack so the matching agent
 * finds them. Safe to run more than once — it simply adds new reports.
 */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const BASE = process.env.BASE ?? `http://localhost:${process.env.PORT ?? 8787}`;

const found = {
  kind: "found",
  title: "Navy backpack found in the library",
  description:
    "Navy blue backpack with a grey front pocket and a broken zip on that pocket. Blue luggage tag on the left strap.",
  category: "bag",
  colors: ["Navy", "Grey"],
  distinctiveMarks: ["broken zip", "blue luggage tag"],
  location: "Library, 2nd floor",
  occurredAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  reporterName: "Meera",
  reporterContact: "meera@college.edu",
};

const lost = {
  kind: "lost",
  title: "Lost my navy backpack",
  description:
    "Navy canvas backpack, grey front pocket, the zip on the front pocket is broken. Blue luggage tag on the left strap.",
  category: "bag",
  colors: ["Navy", "Grey"],
  distinctiveMarks: ["broken zip", "blue tag on strap"],
  location: "Library, 2nd floor",
  occurredAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  reporterName: "Aarav",
  reporterContact: "aarav@college.edu",
};

async function post(fields, photoPath) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  if (photoPath && existsSync(photoPath)) {
    const bytes = await readFile(photoPath);
    form.append("photo", new Blob([bytes], { type: "image/jpeg" }), "photo.jpg");
  }
  const response = await fetch(`${BASE}/api/reports`, { method: "POST", body: form });
  if (!response.ok) throw new Error(`POST /api/reports failed: ${response.status}`);
  return response.json();
}

const photo = process.argv[2] ?? "scripts/demo-item.jpg";

try {
  const foundResult = await post(found, photo);
  console.log(`found report: ${foundResult.report.id}`);
  const lostResult = await post(lost, null);
  console.log(`lost report:  ${lostResult.report.id}`);
  console.log(`${lostResult.matches.length} match(es) created. Open ${BASE.replace("8787", "5173")} and check the Matches tab.`);
  console.log(
    "Demo answers (in the order asked): contents = black umbrella, spiral notebook, blue water bottle; tag = name and hostel room in black ink; front pocket = small silver key.",
  );
} catch (error) {
  console.error("Seed failed:", error.message);
  console.error("Is the API running? Try `npm run dev` first.");
  process.exit(1);
}
