# CampusFind — School Lost & Found Portal & Smart Recovery Assistant

CampusFind is a full-stack school lost-and-found portal featuring a context-aware **Smart Recovery Assistant**, multimodal item matching, scheduled pickup verification codes, role-based administration, and accessibility-first multilingual support.

---

## Chosen Vertical

**Campus & School Lost-and-Found Operations (`CampusFind`)**

Schools handle dozens of misplaced laptops, calculators, water bottles, hoodies, ID cards, and backpacks every week across libraries, science labs, cafeterias, and gyms. Traditional physical lost-and-found bins create friction for students, staff, and front-office administrators:

- Students do not know whether a lost item has already been turned in.
- Finders and front-office staff struggle to verify true ownership safely.
- Important announcements and recovery bottlenecks lack visibility.

CampusFind solves this end-to-end by combining a verified campus item catalog, automated photo + text similarity matching, a 6-character handoff verification code flow, and an intelligent context-aware assistant that guides each user based on their live state.

---

## Approach and Logic

### 1. Context-Driven Decision Engine (Not a Generic Chatbot)
Instead of offering a disconnected chat window, the **CampusFind Recovery Assistant** (`POST /api/assistant`) receives a structured, PII-free `AssistantContextSnapshot` compiled from live application state (`src/services/assistantService.ts`):

- **Identity & Verification State**: `guest`, `student` (verified vs. unverified email), or `admin`.
- **UI & Localization State**: active view (`browse`, `my-items`, `claims`, `alerts`, `admin`), active language (`en`, `es`, `fr`, `de`, `ar`), theme, and current search/category filters.
- **Live Recovery Data**: up to 40 active catalog items (IDs, titles, categories, colors, brands, locations, dates, statuses), the user's `suggestedMatches`, `pendingClaims` (with pickup locations/dates/slots and claimant/finder role), and recent campus announcements.

### 2. Logical Decision Rules
The backend assistant applies deterministic role/workflow rules alongside `@google/genai` (`gemini-4-hydrogen` with structured JSON `responseSchema`):

1. **Email Verification & Role Gating**:
   - Unauthenticated or unverified users can freely search and inspect public catalog items, but cannot post reports, confirm matches, or claim pickups. When their request involves posting or claiming, the assistant explains the gate and emits an `open_auth` action.
   - Non-admin users never receive `admin` navigation actions (enforced both in the prompt rules and in server-side output sanitization).
2. **Triage of Active Claims & Matches**:
   - When a signed-in user has active `pendingClaims` or unreviewed `suggestedMatches`, the assistant prioritizes surfacing exact item titles, match scores, and scheduled pickup details alongside direct `inspect_item` or `navigate` actions.
3. **Catalog Search vs. Structured Report Drafting**:
   - When a user describes an item they lost or found (e.g., *"I lost my silver headphones in the Main Library"*), the assistant compares it against live `catalogItems`.
   - If plausible matches exist, it surfaces them with `inspect_item` / `filter_catalog` actions.
   - If the user wants to file a report or no candidate exists, it populates a structured `draftPost` (`type`, `title`, `category`, `color`, `brand`, `location`, `description`) and enables **1-click pre-filling** into `ReportItemModal`.
4. **Server-Side Action & Data Sanitization**:
   - Every action returned by the model is validated in `server.ts` against known catalog IDs, allowed categories, allowed views, and the caller's verified/admin permissions before reaching the client UI.

---

## How the Solution Works

1. **Client Context Compilation (`src/services/assistantService.ts`)**:
   - `buildAssistantContextSnapshot` distills current React state (user status, catalog summary, active items, matches, pending claims, announcements) without including sensitive PII such as reporter email addresses or private contact documents.
   - `getContextQuickPrompts` dynamically generates 3 starter prompts tailored to the user's current state (Guest, Unverified Student, Verified Student with matches/claims, or Admin).
2. **Server-Side AI Reasoning (`server.ts` — `POST /api/assistant`)**:
   - Calls `@google/genai` (`gemini-4-hydrogen`, `ThinkingLevel.LOW`) using `GEMINI_API_KEY` strictly on the server.
   - Enforces a JSON `responseSchema` returning:
     - `reply`: Concise guidance in the user's active locale.
     - `reasoningSummary`: 1-sentence explanation of which context signals determined the advice.
     - `recommendedActions`: Up to 3 executable UI actions (`filter_catalog`, `inspect_item`, `open_report`, `navigate`, `open_auth`, `toggle_theme`).
     - `draftPost`: Optional structured report draft extracted from natural language.
3. **Interactive UI Execution (`src/components/SmartAssistantDrawer.tsx` & `src/App.tsx`)**:
   - Clicking an action chip immediately filters the catalog, opens the matching item modal, navigates to Claims/My Items/Admin, or opens `ReportItemModal` pre-filled with `draftPost`.
4. **Multimodal Matching & Verified Handoff (`POST /api/match`, `POST /api/uploads`, `POST /api/notify`)**:
   - Creating a new item uploads compressed photos to `/uploads`, stores public item metadata in `/items/{id}` and isolates PII in `/items/{id}/private/contact`, then compares against opposite-type catalog entries via Gemini multimodal matching (`POST /api/match`).
   - Claiming an item schedules a pickup time/location and generates a 6-character alphanumeric verification code stored in `/claims/{id}`, which the finder or admin validates at physical handoff to transition the item to `returned`.

---

## Assumptions Made

- **Single-Campus Scope & Front-Office Handoff**: Assumes all items belong to one school campus with a supervised Main Front Office or designated campus pickup spots and standard school-day pickup slots.
- **School Email Verification Gate**: Assumes students and staff sign up with verifiable email addresses (`emailVerified === true` enforced by Firebase Auth and `firestore.rules`) before posting, matching, or claiming items, while guests remain read-only for public listings.
- **PII Isolation**: Assumes public item listings must never expose reporter email addresses; contact details are isolated in `/items/{itemId}/private/contact` (accessible only to the item owner and admins) and omitted from assistant prompts.
- **Graceful Degradation Without Optional Services**:
  - Outbound email (`POST /api/notify`) assumes SMTP credentials (`SMTP_*`) may be omitted in local or test environments and cleanly records in-app notifications in Firestore (`deliveryChannel: 'inapp_logged'`) instead of failing item workflows.
  - Client network requests use explicit timeouts (`fetchWithTimeout`) and `localStorage` caching so previously synced catalog items remain viewable offline.
- **Upload Format & Constraints**: Assumes item photos are JPEG, PNG, or WebP files under 4 MB, resized client-side before upload to `/api/uploads`.

---

## Features & Accessibility

- **Verified Student & Admin Accounts**: Email/password registration, verification status checks, and bootstrapped admin support (`admins` collection + verified bootstrap email).
- **Live Map & Find My Device**: Interactive Google Maps view (`@vis.gl/react-google-maps` with `AdvancedMarker` and `Pin`), explicit opt-in live GPS tracking (`navigator.geolocation.watchPosition`), private owner-scoped device beacons (`/beacons/{beaconId}`), multi-session acoustic finder chime, Haversine distance/bearing telemetry, and optional GPS coordinates on lost/found item reports.
- **Automated Multimodal Matching**: Scores text attributes and uploaded item images (`0–100`) with factual reasons.
- **Pickup Claims & Verification Codes**: Scheduled campus pickup dates/time slots with 6-character handoff verification codes.
- **Admin Analytics Dashboard**: Recovery rate metrics, 7-day / 14-day lost-found-returned trend charts, category breakdown, and campus-wide urgent/normal announcements.
- **Accessibility & Localization**:
  - Accessible modal focus traps, `Escape` handling, keyboard tablist navigation, and skip-to-main link
  - Web Speech voice navigation + spoken feedback (`Alt + V`) and manual command bar
  - Light/Dark liquid glass theme + High Contrast mode
  - 5-language support (`en`, `es`, `fr`, `de`, `ar` with RTL layout and `Intl` date/number formatting)

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, `@vis.gl/react-google-maps`, Lucide Icons, Motion
- **Backend**: Node.js (`>= 20`), Express 4, `@google/genai`, Nodemailer
- **Database & Auth**: Firebase Authentication & Cloud Firestore

---

## Database Setup (Firebase & Cloud Firestore)

CampusFind uses Cloud Firestore with strict schema validation and zero-trust role rules defined in `firebase-blueprint.json` and `firestore.rules`.

### Firestore Collections

| Collection Path | Purpose |
| --- | --- |
| `/users/{userId}` | Verified student/admin profile and email notification preferences |
| `/admins/{userId}` | Authoritative administrator roster keyed by UID |
| `/items/{itemId}` | Public campus lost and found item listings (optional GPS pin, no PII) |
| `/items/{itemId}/private/{docId}` | Isolated reporter contact email (admin/owner only) |
| `/beacons/{beaconId}` | Private Find My Device live location beacons (owner/admin only) |
| `/matches/{matchId}` | Automated similarity matches between lost and found items |
| `/claims/{claimId}` | Scheduled pickup requests and 6-character handoff verification codes |
| `/notifications/{notificationId}` | Email and in-app notification logs |
| `/announcements/{announcementId}` | Campus-wide admin notices (`normal` / `urgent`) |
| `/meta/{docId}` | One-time catalog seed sentinel (`meta/seed`) |

### Connecting Your Own Firebase Project (From GitHub)

1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/), enable **Authentication** (Email/Password), and provision **Cloud Firestore**.
2. Configure your project credentials using either method:
   - **Option A (Recommended for local/CI)**: Copy `.env.example` to `.env` and fill in `VITE_FIREBASE_*` and `GEMINI_API_KEY`.
   - **Option B**: Update `firebase-applet-config.json`, `.firebaserc`, and `firebase.json` with your project ID and Firestore database ID.
3. Deploy Firestore rules and indexes with the Firebase CLI:
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore
   ```
4. Lint security rules locally at any time:
   ```bash
   npm run lint:rules
   ```

---

## Local Development & GitHub Quick Start

### 1. Prerequisites

- **Node.js** `>= 20.0.0` (Node 22+ recommended)
- **npm**

### 2. Install & Configure

```bash
git clone <your-github-repo-url>
cd campusfind
npm install
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for Assistant & Matching) | Server-side Gemini API key used by `POST /api/assistant` and `POST /api/match` |
| `APP_URL` | Optional | Public URL of the deployed application |
| `PORT` | Optional | Server port (defaults to `3000`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | SMTP credentials for outbound notification emails |
| `VITE_FIREBASE_*` | Optional | Overrides `firebase-applet-config.json` for Firebase Auth/Firestore |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional (Required for Live Map) | Restricted Google Maps JavaScript API key used by `@vis.gl/react-google-maps` |

### 3. Run & Verify

```bash
# Development (Express API + Vite middleware on port 3000)
npm run dev

# Type-check & Firestore security rules check
npm run lint
npm run lint:rules

# Production build & start
npm run build
npm start
```

---

## API Endpoints (`server.ts`)

- `GET /api/health` — Service health check (`{ ok: true }`)
- `POST /api/assistant` — Context-aware Smart Recovery Assistant (`@google/genai` structured decisions, actions, and report drafts)
- `POST /api/match` — Multimodal lost/found similarity scoring (`@google/genai`)
- `POST /api/uploads` — Validates and stores JPEG/PNG/WebP item photos (up to 4 MB) in `/uploads`
- `POST /api/notify` — Dispatches outbound notification emails via SMTP when configured
