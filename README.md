# Lost &amp; Found Detective

An agentic AI platform that reunites people with their belongings.

Lost-and-found reports are messy, written by different people, and stored in different
places. A finder writes "navy rucksack, zip gone, blue tag"; the owner writes "dark blue
backpack with a broken front pocket and a luggage tag". No exact search matches those two,
so items sit in a drawer until they are thrown away.

This project connects them with a four-agent pipeline: **vision → matching → verification →
notification**. Every step is logged and explained, and no item is handed over on an
unverified guess.

---

## Problem Statement Alignment

The brief asks for a system that "intelligently connects lost-item reports with found-item
submissions by analysing images, descriptions, timestamps, and locations", "autonomously
identifies potential matches", "verifies ownership through relevant questions", "notifies
users", and coordinates recovery "through a coordinated agentic workflow".

| Requirement | How it is met |
| --- | --- |
| Analyse images | The **vision agent** converts a photo into structured attributes: category, colours, brand, material, distinctive marks, visible text, confidence. |
| Analyse descriptions, timestamps, locations | The **matching agent** scores six weighted signals: category, description text, colour, distinguishing marks, location and timeline. |
| Autonomously identify matches | A new report is compared against every open report of the opposite kind the moment it is submitted. Candidates above a threshold are stored automatically. |
| Verify ownership through relevant questions | The **verification agent** writes three questions whose answers a real owner would know and a stranger could not guess, then grades the answers. |
| Notify users | The **notification agent** sets report states and produces a concrete handover plan naming the place, the time and both people. |
| Coordinated agentic workflow | The **orchestrator** runs the four agents in sequence, isolates failures, retries safely with deterministic fallbacks, and records a timing trace for every step. |

Nothing is returned on a score alone: a match always passes through an ownership check.

## Google Services (Gemini)

Gemini is used for the two jobs that are genuinely hard to hand-code — reading a photo and
grading free-text ownership answers.

- **Model:** `gemini-3.5-flash-lite` by default, configurable with `GEMINI_MODEL`.
- **Vision:** `server/vision.ts` sends the image as inline base64 with
  `responseMimeType: "application/json"` and `temperature: 0.1`, then validates the result
  with zod. The prompt forbids inventing owners, names or prices, and requires the model to
  lower its confidence when the photo is unclear.
- **Verification:** `server/verification.ts` generates ownership challenges and grades
  answers with a rubric (`confirmed` / `likely` / `unlikely`).
- **Tolerant parsing:** models occasionally return a string where a list is expected, or
  omit a key entirely. `shared/types.ts` coerces those shapes instead of discarding an
  otherwise valid analysis — a real failure mode this build hit and fixed.
- **Graceful degradation:** with no key, or with `DEMO_MODE=1`, every Gemini call is
  replaced by a deterministic local implementation. The app stays fully usable and the
  whole test suite runs offline.
- **Key handling:** the key is read server-side only. It is never sent to the browser,
  never logged, and never committed — `.env` is git-ignored and `.env.example` ships empty.

## Testing

```bash
npm test          # 68 tests, no network required
npm run test:watch
```

The suite runs entirely offline: `DEMO_MODE=1` swaps Gemini for deterministic doubles, so
CI needs no key.

| File | Covers |
| --- | --- |
| `tests/text.test.ts` | Tokenising, synonym collapse, colour families, Jaccard/Dice, Levenshtein, location and time similarity |
| `tests/matching.test.ts` | Score bounds, category conflicts, location weighting, reason explanations, ranking, threshold |
| `tests/vision.test.ts` | Gemini output coercion: string-for-list, missing keys, blank text, bad confidence |
| `tests/store.test.ts` | IDs, ordering, filtering, status changes, match lookup, counts |
| `tests/handover.test.ts` | Handover text content and a check that contact details never leak into it |
| `tests/api.test.ts` | Real HTTP: health, validation failures, JSON 404, end-to-end match creation, answer grading |

Three genuine bugs were found and fixed by these tests during the build: a plural-stemming
error, an under-penalised category conflict, and a handover that could omit the owner's name.

## Accessibility

- Semantic landmarks: `header`, `main`, `section`, `aside`, `footer`, and a **skip link**
  as the first focusable element.
- The tab strip is a real ARIA tablist with `aria-selected` and `aria-controls`.
- Every input has a visible `<label>`; errors are linked with `aria-describedby` and
  announced with `role="alert"`.
- Status and match results use `aria-live="polite"` so screen readers hear agent outcomes.
- A visible 3px focus ring on every interactive element; `prefers-reduced-motion` disables
  all transitions.
- Colour is never the only signal: scores carry a plain-language label
  ("Very strong match"), and every trace step has an icon *and* a text status.
- Text meets WCAG AA contrast against the dark surface; tap targets are at least 40px.

## Efficiency

- **Frontend:** a single Vite bundle, 218 kB uncompressed / ~65 kB gzipped, no UI framework
  beyond React, no icon fonts (icons are text glyphs), and `loading="lazy"` on report
  thumbnails.
- **Server:** the matching engine is pure CPU work over an in-memory store — hundreds of
  reports compare in milliseconds. Only the top three candidates are sent to the
  verification agent, so a submission costs at most one vision call plus three question
  generations.
- **Network:** photos are capped at 8 MB and JSON bodies at 64 kB, so a request cannot be
  used to exhaust memory.
- **Persistence:** writes are debounced and atomic (temp file + rename), so a burst of
  submissions costs one disk write, and a crash cannot leave a half-written state file.
- **Failure is cheap:** a failed Gemini call degrades to a local fallback instead of
  retrying in a loop.
- The trace reports per-agent milliseconds, so any regression is visible in the UI.

## Code Quality

- TypeScript everywhere, `strict` plus `noUncheckedIndexedAccess`, `noUnusedLocals` and
  `noUnusedParameters`.
- Clear layer boundaries:
  - `shared/` — types, text utilities and the matching engine. Pure, dependency-free,
    fully unit tested.
  - `server/` — one file per agent (`vision`, `verification`), plus the orchestrator
    (`pipeline`), the state store and the thin HTTP layer.
  - `src/` — React components; all network access sits in one `api.ts` client.
- **The decision logic is deliberately not a model.** A model writes the questions and reads
  the photo, but scoring is deterministic arithmetic with published weights, so any match
  can be explained and reproduced.
- Every exported function has a short doc comment stating what it does and why.
- Consistent formatting (Prettier) and linting (ESLint, typescript-eslint) are one command
  each: `npm run lint`, `npm run format`.
- No `any` in application code; no dead code; no barrel files.

## Security

- **Validation at the boundary:** every request body is parsed with zod before it reaches
  business logic, with explicit length caps on all free text.
- **Upload hardening:**
  - MIME type allow-list: JPEG, PNG, WebP only.
  - 8 MB size cap and a single-file limit.
  - Filenames are replaced with random UUIDs, so a malicious name cannot escape the upload
    directory or overwrite a file.
  - Static serving denies dotfiles and directory listings.
- **No secret leakage:** the Gemini key is server-side only; `.env` is ignored; the client
  bundle contains no credential. Verified by reading the built bundle, not assumed.
- **No stack traces to clients:** a central error handler logs server-side and returns a
  generic message.
- **Reduced data exposure:** contact details are never rendered in the report list, never
  included in handover text (asserted by a test), and only used after verification passes.
- **Prompt-injection resistance:** the vision and grading prompts are fixed system
  instructions; user text is passed as data, and the grading prompt explicitly treats
  answers copied from the public report as evidence *against* ownership.
- **Persistence safety:** state is written atomically; a corrupt file is ignored rather
  than crashing the server.

## Running it

```bash
npm install
cp .env.example .env      # then paste your Gemini key
npm run dev               # API on :8787, UI on :5173
```

No key? Leave `GEMINI_API_KEY` empty (or set `DEMO_MODE=1`) and the whole app still runs
with deterministic local stand-ins.

```bash
npm run build             # typecheck + production bundle
npm start                 # serve the API
```

### Architecture

```
photo + description
        │
        ▼
  ┌─────────────┐   structured attributes
  │ vision      │◀── Gemini (image → JSON, zod-validated)
  └─────────────┘
        │
        ▼
  ┌─────────────┐   score + weighted reasons
  │ matching    │◀── pure TypeScript, 6 signals
  └─────────────┘
        │
        ▼
  ┌─────────────┐   three ownership questions
  │ verification│◀── Gemini (generate + grade), template fallback
  └─────────────┘
        │
        ▼
  ┌─────────────┐   handover plan + status changes
  │ notification│
  └─────────────┘
        │
        ▼
   trace shown in the UI
```

### API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness, Gemini mode, totals |
| `GET` | `/api/reports?kind=lost\|found` | List reports (contact details excluded from the UI) |
| `GET` | `/api/reports/:id` | One report |
| `GET` | `/api/matches` | Ranked match candidates |
| `POST` | `/api/reports` | Submit a report (multipart: fields + optional `photo`) |
| `POST` | `/api/matches/:id/verify` | Grade ownership answers, produce a handover |

### Try it in two minutes

```bash
npm run dev
npm run seed     # in a second terminal: creates a demo lost + found pair
```

Then open <http://localhost:5173>:

1. The **Matches** tab already shows a scored pair.
2. Read the reasons under the score — each one names the signal and the evidence.
3. Answer the three ownership questions with details a stranger could not know.
4. Read the verdict and the handover plan.

Or file a fresh report on the **New report** tab and watch the agent trace fill in
live on the right.

---

Built for **PromptWars · Best Innovation University**.
