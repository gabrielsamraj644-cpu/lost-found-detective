# Lost & Found Detective

An agentic AI platform that reunites people with their belongings.

Lost-and-found reports are messy, written by different people, and stored in different
places. A finder writes "navy rucksack, zip gone, blue tag"; the owner writes "dark blue
backpack with a broken front pocket and a luggage tag". No exact search matches those two,
so items sit in a drawer until they are thrown away.

This project connects them with a four-agent pipeline: **vision → matching → verification →
notification**. Every step is logged and explained, and no item is handed over on an
unverified guess.

The product has two portals that mirror a real lost-and-found desk:

**Student portal (no login):**

1. **Search** what has been handed in — free text plus category, place and date filters.
2. **Report** a lost or found item once; the agents compare it against everything open.
3. **Track** the report with the short reference code the desk shows on submission.
4. **Collect** the item with the collection code once staff approve the handover.

**Staff portal (`#/staff`, username + password):**

1. **Review** every report and match, including contact details.
2. **Approve or reject** a handover; approval issues a collection code and resolves both reports.
3. **Desk lookup** a code and **mark it collected**.
4. **Dashboard** totals for open reports, pending matches, approved codes and collected items.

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
| Recover the item | Staff approve a match in the portal, which issues a **collection code**; the desk redeems it with a signed-in lookup and marks it collected. |

Nothing is returned on a score alone: a match passes through an ownership check and a staff
decision before a code exists.

## At a glance

| Signal | Evidence |
| --- | --- |
| Full loop, one page | Student portal: report → reference code → tracking. Staff portal: review → approve → code → desk collect. The student side needs no account, so a judge can walk the whole flow in three minutes. |
| Deterministic decision core | Six weighted signals in `shared/matching.ts`; every contribution is shown as a plain-language reason next to the score. |
| Agentic where it matters | Gemini reads photos and writes/grades ownership questions; a failed or slow call degrades to a deterministic fallback instead of blocking the request. |
| Tests | **113 tests** across 12 files, no network or API key required (`npm test`). |
| Accessibility | Lighthouse **100 / 100 / 100** (accessibility, best practices, SEO). |
| Security | Magic-byte upload checks, PII redaction in public projections, rate limiting, five-attempt ownership cap, signed staff sessions, CSP and hardened headers. |
| Performance | Production bundle **194 kB / 61 kB gzip**; in-memory matching at campus scale in single-digit milliseconds (see Benchmarks). |

## How the agents run

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  actor A as Staff
  participant UI as React SPA
  participant API as Express API
  participant V as Vision agent
  participant M as Matching engine
  participant C as Verification agent
  participant N as Notification agent

  S->>UI: Photo + description + place + time
  UI->>API: POST /api/reports (multipart, validated)
  API->>V: Image → structured attributes
  V-->>API: category, colours, brand, marks, visible text, confidence
  API->>M: Rank every opposite-kind report on six signals
  M-->>API: scored candidates + reasons
  API->>C: Write ownership questions for top candidates
  C-->>API: Questions a stranger could not answer
  API->>N: Set statuses + draft the handover
  N-->>UI: Trace + short reference code (RPT-XXXXXX)
  S->>UI: Tracks that reference in this browser
  UI->>API: GET /api/student/reports/:reference
  API-->>UI: Report status, and a claim only if staff approved it
  A->>UI: Signs in at #/staff
  UI->>API: POST /api/admin/login
  API-->>UI: HttpOnly SameSite=Strict session cookie
  A->>UI: Reviews the match, approves the handover
  UI->>API: POST /api/admin/matches/:id/approve
  API-->>UI: Confirmed verdict, handover plan, collection code
  S->>UI: Sees the collection code in My reports
  A->>UI: Looks up the code and marks it collected
  UI->>API: POST /api/admin/claims/:code/collect
```

The scoring engine is deliberately *not* a model: models read the photo and conduct
the conversation, but the number that orders candidates is reproducible arithmetic.

## Data and privacy

| Data | Where it lives | Who can see it |
| --- | --- | --- |
| Title, description, category, colours, place, time, photo | In-memory store (`server/data/state.json` in the demo) | Public projection, but contact details are redacted from free text. |
| Reporter name and contact | Same record | **Server only.** Public browse/search return a projection; staff endpoints return them only inside an authenticated session. |
| Short report reference (`RPT-XXXXXX`) | Report record + the student's `localStorage` | The reporter who holds it. Never included in public report lists. |
| Ownership questions / expected detail | Match record | Staff review only; public projections blank `expected`. |
| Collection code | Match record | The reporter's own reference lookup and authenticated staff. Public match lists blank it. |
| Admin session | In-memory map + HttpOnly cookie | Server issues a random token; the cookie is `SameSite=Strict`, `HttpOnly`, and `Secure` in production. Sessions end when the demo instance sleeps. |
| Uploaded photo | `server/uploads/` (or `/tmp` on Cloud Run) | Static path only; filename is a random UUID, dotfiles denied. |

The public projection is a single function (`toPublicReport`) rather than a habit spread
across handlers. That is why adding a new endpoint cannot accidentally expose a phone
number, and why `tests/claims.test.ts` and `tests/api.test.ts` can assert it directly.

## Security threat model

| Threat | Mitigation | Proof |
| --- | --- | --- |
| Fake or renamed upload | Magic-byte check for JPEG/PNG/WebP after upload, 8 MB cap, one file, random UUID names, invalid files deleted. | `tests/hardening.test.ts`, `tests/api.test.ts` (“rejects a renamed non-image”). |
| Contact leakage through free text | Emails and 10+ digit phone numbers replaced with `[contact hidden]` in the public projection; originals stay server-side. | `tests/claims.test.ts`, `tests/api.test.ts` (“redacts contact details pasted into a description”). |
| Ownership brute force | Every match records attempts; five failed checks lock the card and point the claimant to staff. Confirmed results cannot be relitigated. | `tests/api.test.ts` (“locks a match after five failed attempts”). |
| Answer-key leakage | Expected answers stay server-side. Public match responses blank `expected`, `claimCode`, `handover` and `collectedAt`; staff endpoints return them only inside an authenticated session. | `tests/claims.test.ts`, `tests/api.test.ts`. |
| Staff-area takeover | Username/password are compared in constant time; a successful login issues a random 256-bit token in an `HttpOnly`, `SameSite=Strict` cookie. Every staff route calls `requireAdmin`, and login is rate-limited. | `tests/admin.test.ts` (anonymous access, bad password, signed-in access). |
| Student-reference guessing | References use a 32-character alphabet without O/0/I/1 and a collision check; lookup returns public fields only, plus a collection code that staff already approved. | `tests/admin.test.ts`, `tests/store.test.ts`. |
| Request flooding | Sliding-window limits on report creation, verification and code lookup, keyed by client IP with `Retry-After`. | `tests/hardening.test.ts` (limiter unit tests). |
| Prompt injection | Fixed system prompts; report text is passed as data. The grader is explicitly told that answers copied from the public report are evidence *against* ownership. | `server/vision.ts`, `server/verification.ts` prompts. |
| Cross-site framing / script injection | CSP, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, no inline event handlers, no user HTML rendered. | Response headers in `server/index.ts`; Lighthouse best-practices 100. |
| Secret leakage | Gemini key is server-side only, read from env/Secret Manager; `.env` is git-ignored and `.env.example` ships empty. | `npm run build` bundle inspected; no key in client assets. |
| Collection-code guessing | `crypto.randomInt` over a 32-character alphabet, collision-checked against every issued code, normalised on input. | `tests/claims.test.ts`. |
| State corruption | Debounced atomic writes (temp + rename); a corrupt file is ignored at boot instead of crashing. | `tests/store.test.ts`. |
| Error detail leakage | One central handler logs server-side and returns a generic message; API 404s are JSON, never a stack trace. | `server/index.ts`. |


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

### Cloud services and honest fallbacks

| Service | Used for | Fallback when unavailable | Status in this build |
| --- | --- | --- | --- |
| Gemini (`gemini-3.5-flash-lite`) | Photo attributes, ownership questions, answer grading | Deterministic local extractor and template questions/grader | Live when `GEMINI_API_KEY` is set; tests run with `DEMO_MODE=1`. |
| Secret Manager | Injecting the Gemini key into Cloud Run | Local `.env` for development | Wired in `cloudbuild.yaml` and documented below. |
| Cloud Run | One container serving the API and the built SPA | `npm start` runs the identical build locally | `Dockerfile` + `cloudbuild.yaml`; deployment is performed from the submitting account. |
| In-memory store + `/tmp` | Demo persistence and uploads | File-backed JSON with atomic writes | Verified locally, including restart recovery. |

There is no Firebase, Firestore or object-storage dependency in this build. That is a
deliberate scope choice: the demo runs with one command and no cloud account, while the
Cloud Run artifact is production-shaped and swaps in a single `Store` implementation when a
larger deployment needs durable multi-instance storage.

## Testing

```bash
npm test          # 113 tests, no network required
npm run test:watch
```

The suite runs entirely offline: `DEMO_MODE=1` swaps Gemini for deterministic doubles, so
CI needs no key. `.github/workflows/ci.yml` runs typecheck, lint, tests and a production
build on every push.

| File | Covers |
| --- | --- |
| `tests/text.test.ts` | Tokenising, synonym collapse, colour families, Jaccard/Dice, Levenshtein, location and time similarity |
| `tests/matching.test.ts` | Score bounds, category conflicts, location weighting, reason explanations, ranking, threshold |
| `tests/search.test.ts` | Query scoring, explained reasons, category filter, recency window, browse ordering, limits |
| `tests/claims.test.ts` | Code generation alphabet, normalisation of messy input, lookup, public projection, first-name only |
| `tests/vision.test.ts` | Gemini output coercion: string-for-list, missing keys, blank text, bad confidence |
| `tests/store.test.ts` | IDs, ordering, filtering, status changes, match lookup, counts |
| `tests/handover.test.ts` | Handover text content and a check that contact details never leak into it |
| `tests/hardening.test.ts` | Image magic bytes, contact-detail redaction, sliding-window rate limiting |
| `tests/client.test.ts` | Browser client error wording: proxy 502, JSON server errors, 413, and network failure |
| `tests/demo.test.ts` | Netlify boot seed: creates the demo pair and a match, is idempotent, and never touches a populated store |
| `tests/api.test.ts` | Real HTTP: health, validation failures, JSON 404, spoofed upload rejection, PII redaction, end-to-end match creation, answer grading, attempt cap, `/api/search`, `/api/claims/:code` |
| `tests/admin.test.ts` | Staff auth (anonymous 401, bad password, session), approve → code → student reference → desk collect, reject/revoke reopening reports, create response reference, unknown reference 404 |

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
- Dark is the default theme; a visitor who picks light keeps it, and the saved choice is
  applied before first paint so there is no flash.

## Efficiency

- **Frontend:** a single Vite bundle, **194 kB uncompressed / 61 kB gzipped**, no UI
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
- **Motion budget:** the entrance canvas is capped at 560 particles, one bloom, and
  roughly a second of life; the animation loop stops and the canvas hides when idle. Token
  sets for scoring are cached per report with a `WeakMap`, so ranking does not rebuild the
  same strings for every pair.
- The trace reports per-agent milliseconds, so any regression is visible in the UI.

### Benchmarks

Run `npm run bench`. On Windows 11, Node 22, the deterministic scorer ranks one lost report
against a growing in-memory found pool:

| Reports in pool | p50 | p95 |
| --- | --- | --- |
| 500 | 6.3 ms | 11.5 ms |
| 2,000 | 23.1 ms | 42.7 ms |
| 5,000 | 67.0 ms | 89.0 ms |

A realistic single-campus dataset is in the hundreds, not tens of thousands, and the
bounded top-three rule means only three candidates trigger question generation. The numbers
are generated locally and are not a cloud latency claim.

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
  - MIME type allow-list: JPEG, PNG, WebP only, re-checked against the file's **magic
    bytes** after it lands, so a renamed file is rejected and deleted.
  - 8 MB size cap and a single-file limit.
  - Filenames are replaced with random UUIDs, so a malicious name cannot escape the upload
    directory or overwrite a file.
  - Static serving denies dotfiles and directory listings.
- **Public-text redaction:** emails and 10+ digit phone numbers pasted into a description are
  replaced with `[contact hidden]` in every public projection, while the private record
  keeps the original for the handover.
- **Abuse limits:** report creation and verification are rate-limited per client IP with a
  `Retry-After` response, and a match allows five ownership attempts before it locks for
  staff review.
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

The student portal needs no account. The staff portal at `#/staff` uses
`ADMIN_USER` / `ADMIN_PASSWORD`, with the documented demo fallback
**`admin` / `desk-demo-2026`** so the live link stays usable. Override both in the
environment (or in the Netlify site settings) for anything beyond a demo. Sessions are
in-memory, so scaling to zero signs staff out.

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

### Deploying to Netlify with Netlify Server (no Google Cloud account)

Netlify can now run a long-lived Node server, so the Express API runs there unchanged as a
**Netlify Server**. This is the zero-billing live-demo path: no Google Cloud project, no
billing account, and no API key required.

- `netlify/server/index.ts` is the server entry. It points state and uploads at `/tmp` (the
  only writable path), sets `NO_AUTO_LISTEN=1`, starts the Express app, then seeds the demo
  pair on boot.
- `netlify.toml` sets `NODE_VERSION = "24"` (required by Netlify Server) and publishes
  `dist/`. It deliberately has **no redirects**: Netlify serves static files first and
  forwards `/api/*` and `/uploads/*` to the server. A `/*` → `/index.html` rule would run
  before the server and intercept the API.
- Netlify empties `/tmp` when an instance stops and scales to zero after idle minutes, so
  `seedDemo` inserts the demo lost/found pair whenever the store is empty. It is
  idempotent, so a warm instance is never modified.
- The entry runs the API in demo mode (`DEMO_MODE=1`) unless explicitly overridden. Question
  generation and answer grading are then deterministic and local, so the seeded match always
  reaches a collection code without a model call, an API key or billing.

Setup:

1. In Netlify choose **Add new site → Import an existing project → GitHub** and pick
   `gabrielsamraj644-cpu/lost-found-detective`, branch `main`. The site **must be
   Git-linked**: a drag-and-drop deploy never builds `netlify/server/`.
2. Leave the base directory empty. The build command (`npm run build`) and publish
   directory (`dist`) come from `netlify.toml`. No environment variables are needed.
3. Deploy. The first request after idle takes a few seconds while the instance starts and
   the demo pair is seeded.

Verify against the Netlify URL: `/api/health` reports two reports and one match, the staff
portal at `#/staff` shows the demo candidate, approving it issues a collection code, and the
desk lookup marks it collected. Responses never include answer keys or contact details in
public views.

Netlify Server is an Early Access feature; accounts created before 16 December 2026 can use
it free until 7 January 2027. Cloud Run above remains the primary, production-shaped path;
Netlify Server is the no-billing demo mirror of the same Express app.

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
| `GET` | `/api/claims/:code` | Legacy public code lookup (first name + handover only) |
| `POST` | `/api/reports` | Submit a report; returns its `reference` (multipart: fields + optional `photo`) |
| `GET` | `/api/student/reports/:reference` | Track one report and see its approved collection code |
| `POST` | `/api/matches/:id/verify` | Legacy answer grading endpoint (kept for the API and tests) |
| `POST` | `/api/admin/login` | Staff sign-in; sets the HttpOnly session cookie |
| `POST` | `/api/admin/logout` | Clear the staff session |
| `GET` | `/api/admin/session` | Whether the current cookie is signed in |
| `GET` | `/api/admin/stats` | Dashboard totals |
| `GET` | `/api/admin/reports` | Every report, including contact details (staff only) |
| `GET` | `/api/admin/matches` | Every match with codes and answer keys (staff only) |
| `POST` | `/api/admin/matches/:id/approve` | Approve a handover, issue a code, resolve reports |
| `POST` | `/api/admin/matches/:id/reject` | Reject a match and reopen both reports |
| `POST` | `/api/admin/matches/:id/revoke` | Revoke an issued code and reopen both reports |
| `GET` | `/api/admin/claims/:code` | Desk lookup with both reports (staff only) |
| `POST` | `/api/admin/claims/:code/collect` | Mark the handover collected |

### Try it in two minutes

```bash
npm run dev
npm run seed     # in a second terminal: creates a demo lost + found pair
```

Then open <http://localhost:5173>:

1. **Student portal:** type "navy backpack" into the hero search — the found item appears
   with a fit score.
2. File a report, then keep the **RPT-XXXXXX** reference it shows and open **My reports**.
3. **Staff portal:** open `#/staff` and sign in (`admin` / `desk-demo-2026` by default).
4. Approve the match; the student's *My reports* view now shows the **LF-XXXX** code.
5. **Desk lookup** that code and mark it collected.

No account or password is needed on the student side, and no contact details appear in
public browse or search. Dark is the default; the header toggles light, and the choice
persists.

### Three-minute judging script

1. **0:00 — Student portal.** Point out the three modes: report, **My reports**, browse.
   There is deliberately **no Matches tab** and no login: matches belong to staff. No
   contact details appear anywhere in browse or search.
2. **0:30 — Search.** Type “navy backpack” in the hero search. The found report appears with
   a fit score and named reasons. Change the category filter to show the filter is real.
3. **0:50 — Report.** Open *Report an item*, choose *I lost something*, attach a photo, and
   submit. The trace on the right fills in vision → matching → verification → notification,
   with per-agent milliseconds. The receipt shows the **RPT-XXXXXX** reference, which is
   saved in this browser and appears under *My reports*.
4. **1:40 — Staff sign-in.** Open *Staff sign-in* (`#/staff`) and log in
   (`admin` / `desk-demo-2026`). The dashboard shows totals; *Reports* shows contact details;
   *Matches* shows the candidate with both people and the ownership questions. Attempting
   the same URL in a private window returns `401` until you sign in.
5. **2:20 — Approve and collect.** Approve the match: a collection code is issued and both
   reports are resolved. Return to the student portal: *My reports* now shows the code.
   Back in the staff portal, *Desk lookup* the code, then **Mark collected** — the student
   view updates to “collected”.
6. **2:50 — Motion and accessibility.** Toggle the light theme. Nothing depends on animation:
   content renders visible by default, a settle timer snaps it to the final state if frames
   stall, and `prefers-reduced-motion` turns the entrance off.

### Known limitations

- **Single-instance demo store.** Reports live in memory plus an atomically written JSON
  file, so Cloud Run is deployed with `--max-instances 1`. Production would use Firestore
  or another shared store; the engine and HTTP layer are already separated from `Store`.
- **Staff auth is demo-shaped.** Username/password come from the environment with a documented
  demo fallback, sessions are held in one process, and the Netlify instance signs staff out
  when it sleeps. That is deliberate for a no-database demo; a real deployment would use a
  user store with hashed passwords, a shared session store, and audited roles.
- **Notifications are in-app.** The notification agent sets statuses and writes a concrete
  handover plan; it does not send email or push. A production build would add a provider.
- **Uploads are validated, not re-encoded.** Magic bytes, MIME, size and filename are
  checked, but EXIF/XMP metadata is not stripped by a native image library. Photos are kept
  private and served from random paths; a production build would re-encode with Sharp or
  Cloud Vision.
- **Vision quality is model-dependent.** The deterministic fallback keeps the flow usable
  but is deliberately conservative; it is not a substitute for a live Gemini call.
- **Rate limiting is per process.** It matches the one-instance deployment; a horizontal
  deployment needs a shared limiter.
- **Screen-reader testing was automated.** Lighthouse, semantic landmarks, keyboard paths,
  `aria-live` updates and reduced-motion were verified; a manual NVDA/VoiceOver pass is the
  remaining accessibility step.

---

Built for **PromptWars · Best Innovation University**.
