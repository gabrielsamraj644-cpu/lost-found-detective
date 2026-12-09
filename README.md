# Lost &amp; Found Detective

An agentic AI platform that reunites people with their belongings.

Lost-and-found reports are messy, written by different people, and stored in different
places. A finder writes "navy rucksack, zip gone, blue tag"; the owner writes "dark blue
backpack with a broken front pocket and a luggage tag". No exact search matches those two,
so items sit in a drawer until they are thrown away.

This project connects them with a four-agent pipeline: **vision → matching → verification →
notification**. Every step is logged and explained, and no item is handed over on an
unverified guess.

The public flow mirrors a real lost-and-found desk:

1. **Search** what has been handed in — free text plus category, place and date filters.
2. **Report** a lost or found item once; the agents compare it against everything open.
3. **Verify** ownership by answering questions a stranger could not guess.
4. **Collect** the item at the desk with the collection code issued on confirmation.

![Lost & Found Detective hero](docs/hero.jpeg)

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
| Recover the item | A confirmed match issues a **collection code**; the desk redeems it on the *Collect an item* panel. |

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
- **Timeouts:** every model call carries an explicit `httpOptions.timeout`, so a slow
  response degrades to the offline fallback instead of holding a request open.
- **Graceful degradation:** with no key, or with `DEMO_MODE=1`, every Gemini call is
  replaced by a deterministic local implementation. The app stays fully usable and the
  whole test suite runs offline.
- **Key handling:** the key is read server-side only. On Cloud Run it is injected from
  Secret Manager, never baked into the image. It is never sent to the browser, never
  logged, and never committed — `.env` is git-ignored and `.env.example` ships empty.

## Testing

```bash
npm test          # 89 tests, no network required
npm run test:watch
```

The suite runs entirely offline: `DEMO_MODE=1` swaps Gemini for deterministic doubles, so
CI needs no key.

| File | Covers |
| --- | --- |
| `tests/text.test.ts` | Tokenising, synonym collapse, colour families, Jaccard/Dice, Levenshtein, location and time similarity |
| `tests/matching.test.ts` | Score bounds, category conflicts, location weighting, reason explanations, ranking, threshold |
| `tests/search.test.ts` | Query scoring, explained reasons, category filter, recency window, browse ordering, limits |
| `tests/claims.test.ts` | Code generation alphabet, normalisation of messy input, lookup, public projection, first-name only |
| `tests/vision.test.ts` | Gemini output coercion: string-for-list, missing keys, blank text, bad confidence |
| `tests/store.test.ts` | IDs, ordering, filtering, status changes, match lookup, counts |
| `tests/handover.test.ts` | Handover text content and a check that contact details never leak into it |
| `tests/api.test.ts` | Real HTTP: health, validation failures, JSON 404, end-to-end match creation, answer grading, `/api/search`, `/api/claims/:code` |

Genuine bugs found and fixed by these tests during the build: a plural-stemming error, an
under-penalised category conflict, a handover that could omit the owner's name, and a public
report projection that could have leaked contact details.

## Accessibility

Verified with Lighthouse: **100 / 100 accessibility**, 100 best practices, 100 SEO.

- Semantic landmarks: `header`, `main`, `section`, `aside`, `footer`, and a **skip link**
  as the first focusable element.
- The desk tabs are a real ARIA tablist with `aria-selected` and `aria-controls`; the hero
  search is a labelled `<form role="search">`.
- Every input has a visible `<label>` or a documented `aria-labelledby`; errors are linked
  with `aria-describedby` and announced with `role="alert"`.
- Status, match outcomes and desk lookups use `aria-live="polite"`.
- A visible 3px focus ring on every interactive element. `prefers-reduced-motion` disables
  all transitions. Sections are assembled from dust on scroll, but content is never
  *dependent* on motion: it renders visible by default, is only hidden after React mounts,
  and a settle timer snaps it to its final state if frames or the observer stall.
- Colour is never the only signal: scores carry a plain-language label ("Very strong
  match"), and every trace step has an icon *and* a text status.
- Both themes meet WCAG AA contrast, enforced by bumping muted text and the accent until
  Lighthouse reported zero failures.
- Light is the default theme; dark is an explicit, remembered opt-in applied before first
  paint so there is no flash.

## Efficiency

- **Frontend:** a single Vite bundle, 176 kB uncompressed / **56 kB gzipped**, no UI
  framework beyond React, no icon font (inline SVG set), and `loading="lazy"` on
  thumbnails. Validation schemas (zod) are server-only and never reach the browser: the
  client imports its dropdown values from a dependency-free catalogue module.
- **Server:** the matching engine is pure CPU work over an in-memory store — hundreds of
  reports compare in milliseconds. Search scores the found pool with the same primitives.
  Only the top three candidates are sent to the verification agent, so a submission costs at
  most one vision call plus three question generations.
- **Network:** photos are capped at 8 MB and JSON bodies at 64 kB, so a request cannot be
  used to exhaust memory.
- **Persistence:** writes are debounced and atomic (temp file + rename), so a burst of
  submissions costs one disk write, and a crash cannot leave a half-written state file.
- **Caching:** hashed assets are cached for an hour; `index.html` is always revalidated so a
  deploy is picked up on the next visit.
- **Failure is cheap:** a failed or timed-out Gemini call degrades to a local fallback
  instead of retrying in a loop.
- **Motion budget:** the dust entrance is capped at 64 fixed-position motes, one cloud per
  scroll gesture, and every node is removed after 1.4s, so animation never accumulates.
- The trace reports per-agent milliseconds, so any regression is visible in the UI.

## Code Quality

- TypeScript everywhere, `strict` plus `noUncheckedIndexedAccess`, `noUnusedLocals` and
  `noUnusedParameters`. `npm run typecheck` and `npm run lint` are clean.
- Clear layer boundaries:
  - `shared/` — catalogue constants, types, text utilities, the matching engine and the
    search scorer. Pure, dependency-free, fully unit tested.
  - `server/` — one file per agent (`vision`, `verification`), plus the orchestrator
    (`pipeline`), collection codes (`claims`), the state store and the thin HTTP layer.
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
  business logic, with explicit length caps on all free text; query parameters are typed and
  validated (`category` must be a known category).
- **Upload hardening:**
  - MIME type allow-list: JPEG, PNG, WebP only.
  - 8 MB size cap and a single-file limit.
  - Filenames are replaced with random UUIDs, so a malicious name cannot escape the upload
    directory or overwrite a file.
  - Static serving denies dotfiles and directory listings.
- **No secret leakage:** the Gemini key is server-side only; `.env` is ignored; the client
  bundle contains no credential. Verified by reading the built bundle, not assumed.
- **Data minimisation:** the browse, search and report endpoints return a `PublicReport`
  projection with **no** contact details and no internal notes. Contact data is only used
  after ownership is verified. The desk lookup shows a first name only.
- **Hardened responses:** `Content-Security-Policy`, `X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy` and a restrictive `Permissions-Policy` are set
  on every response; `x-powered-by` is disabled.
- **No stack traces to clients:** a central error handler logs server-side and returns a
  generic message.
- **Collection codes** use `crypto.randomInt` over an alphabet without O/0 and I/1, so a
  code is unguessable and unambiguous when read aloud. New codes are checked against every
  code already issued, so the desk lookup always resolves to one match.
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
npm run build             # typecheck + SPA bundle + compiled server
npm start                 # one process serving the API and dist/ on :8080
```

`npm start` serves the built SPA with a history fallback, so the whole product is a single
container — the same thing Cloud Run runs.

### Deploying to Cloud Run

The repository ships a multi-stage `Dockerfile` and a `cloudbuild.yaml`. One-time setup, per
project:

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
    artifactregistry.googleapis.com secretmanager.googleapis.com

gcloud secrets create gemini-api-key --replication-policy=automatic
printf '%s' "$GEMINI_API_KEY" | gcloud secrets versions add gemini-api-key --data-file=-

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')-compute@developer.gserviceaccount.com" \
    --role="roles/secretmanager.secretAccessor"
```

Then, from the repository root:

```bash
gcloud builds submit --config cloudbuild.yaml
```

If you would rather skip the YAML, the same image can be built straight from source:

```bash
gcloud run deploy lost-found-detective --source . --region asia-south1 \
    --allow-unauthenticated --port 8080 --max-instances 1 \
    --set-secrets=GEMINI_API_KEY=gemini-api-key:latest \
    --set-env-vars=GEMINI_MODEL=gemini-3.5-flash-lite
```

`--max-instances 1` is deliberate: reports live in one in-memory store plus `/tmp`, so a
single instance keeps uploads, matches and collection codes consistent. A larger deployment
would swap the store for Firestore and uploads for Cloud Storage.

The build compiles the SPA and the API, pushes `gcr.io/$PROJECT_ID/lost-found-detective`,
and deploys to Cloud Run with `--allow-unauthenticated`, `PORT=8080`, 1 vCPU / 512 MiB, and
`GEMINI_API_KEY` mounted from Secret Manager. Uploads and state live under `/tmp`, which is
writable in the container; on a scale-to-zero instance they are intentionally ephemeral.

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
  ┌─────────────┐   handover plan + collection code
  │ notification│
  └─────────────┘
        │
        ▼
   trace shown in the UI
```

### API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness, Gemini mode, model, totals, version |
| `GET` | `/api/reports?kind=lost\|found` | Public report list (no contact details) |
| `GET` | `/api/reports/:id` | One public report |
| `GET` | `/api/search?q=&category=&location=&days=` | Ranked search over found items |
| `GET` | `/api/claims/:code` | Redeem a collection code at the desk |
| `GET` | `/api/matches` | Ranked match candidates |
| `POST` | `/api/reports` | Submit a report (multipart: fields + optional `photo`) |
| `POST` | `/api/matches/:id/verify` | Grade ownership answers, produce a handover and a code |

### Try it in two minutes

```bash
npm run dev
npm run seed     # in a second terminal: creates a demo lost + found pair
```

Then open <http://localhost:5173>:

1. Type "navy backpack" into the hero search — the found item appears with a fit score.
2. Open the **Matches** tab; a scored pair is already waiting.
3. Read the reasons under the score — each one names the signal and the evidence.
4. Answer the three ownership questions with details a stranger could not know.
5. Read the verdict, the handover plan and the **collection code**; paste the code into
   *Collect an item* to see exactly what the desk sees.

Or file a fresh report on the **Report an item** tab and watch the agent trace fill in on
the right. Toggle dark mode from the header; the choice persists.

---

Built for **PromptWars · Best Innovation University**.
