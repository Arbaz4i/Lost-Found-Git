# CampusFind — Smart School Lost & Found Portal

CampusFind is a full-stack school lost-and-found web application built with React, TypeScript, Vite, Tailwind CSS, Express, Firebase Authentication & Cloud Firestore, and server-side multimodal item matching.

---

## Features

- **Verified Student & Admin Accounts**: Email/password registration and sign-in with mandatory email verification before posting items, claiming returns, or triggering matches.
- **Lost & Found Catalog**: Report lost or found items with photos, category, color, brand, campus location, date, and private identifying details.
- **Automated Smart Matching**: Server-side multimodal similarity scoring (`/api/match`) compares text attributes and item photos, generating 0–100 match scores with factual reasons.
- **Scheduled Pickup Claims & Handoff Verification**: Claimants pick a campus location, date, and time slot to receive a 6-character alphanumeric verification code verified by the finder or an admin at handoff.
- **Admin Analytics Dashboard**: Real-time recovery metrics, 7-day / 14-day lost-found-returned trend charts, category breakdown, campus-wide announcements, and item status management.
- **Email & In-App Notifications**: Logs notifications in Firestore and optionally sends outbound emails via SMTP (`/api/notify`) for new posts, matches, claims, status updates, and urgent announcements.
- **Accessibility, Voice Navigation & Localization**:
  - Built-in Web Speech voice navigation and spoken summaries
  - Keyboard-accessible modals, tablists, skip-to-main navigation, and high-contrast + dark mode themes
  - Multi-language UI with `Intl` formatting (`en`, `es`, `fr`, `de`, `ar` including RTL layout support)
  - Offline cache fallback (`localStorage`) and request timeouts for slow networks

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion
- **Backend**: Node.js (`>= 20`), Express 4, `@google/genai`, Nodemailer
- **Database & Auth**: Firebase Authentication & Cloud Firestore

---

## Repository Structure

```text
├── .env.example                 # Environment variable template (no secrets)
├── .firebaserc                  # Firebase project alias configuration
├── .gitignore                   # GitHub-safe ignore rules (keeps .env.example & uploads/.gitkeep)
├── eslint.config.mjs            # ESLint security-rules config for Firestore
├── firebase-applet-config.json  # Firebase Web SDK & Firestore database config
├── firebase-blueprint.json      # Canonical Firestore entity schema blueprint
├── firebase.json                # Firebase CLI config (Firestore database, rules, indexes)
├── firestore.indexes.json       # Firestore index definitions
├── firestore.rules              # Hardened zero-trust Firestore security rules
├── firestore.rules.test.ts      # Adversarial payload specification ("Dirty Dozen")
├── index.html                   # HTML entry point with theme/locale bootstrap
├── metadata.json                # Application metadata & permissions
├── package.json                 # Dependencies and scripts
├── security_spec.md             # Security architecture & invariants specification
├── server.ts                    # Express server + API routes + Vite dev/static middleware
├── vite.config.ts               # Vite bundler & asset copy configuration
├── uploads/                     # Runtime photo upload directory (tracked via .gitkeep)
└── src/
    ├── App.tsx                  # Main application shell & view routing
    ├── firebase.ts              # Firebase initialization, DB connection check & error handler
    ├── index.css                # Tailwind CSS & liquid glass / high-contrast styles
    ├── main.tsx                 # React root & localization provider
    ├── types.ts                 # Shared TypeScript interfaces & validation constants
    ├── components/              # Auth, Modals, Claims, Alerts, Admin Dashboard, Voice Navigator
    ├── hooks/                   # Accessible modal & keyboard tablist hooks
    ├── i18n/                    # Translations & locale-aware date/number formatters
    ├── services/                # Firestore CRUD, matching, claims, notifications & seeding
    └── utils/                   # Timeout fetch & safe local cache helpers
```

---

## Database Setup (Firebase & Cloud Firestore)

CampusFind uses Cloud Firestore with strict schema validation and role-based access rules defined in `firebase-blueprint.json` and `firestore.rules`.

### Firestore Collections

| Collection Path | Purpose |
| --- | --- |
| `/users/{userId}` | Verified student/admin profile and email notification preferences |
| `/admins/{userId}` | Authoritative administrator roster keyed by UID |
| `/items/{itemId}` | Public campus lost and found item listings (no PII) |
| `/items/{itemId}/private/{docId}` | Isolated reporter contact email (admin/owner only) |
| `/matches/{matchId}` | Automated similarity matches between lost and found items |
| `/claims/{claimId}` | Scheduled pickup requests and 6-character handoff verification codes |
| `/notifications/{notificationId}` | Email and in-app notification logs |
| `/announcements/{announcementId}` | Campus-wide admin notices (`normal` / `urgent`) |
| `/meta/{docId}` | One-time catalog seed sentinel (`meta/seed`) |

### Connecting Your Own Firebase Project (From GitHub)

1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/), enable **Authentication** (Email/Password sign-in), and provision **Cloud Firestore**.
2. Configure your project credentials using either method:
   - **Option A (Recommended for local/CI)**: Copy `.env.example` to `.env` and fill in the `VITE_FIREBASE_*` variables (plus `GEMINI_API_KEY`).
   - **Option B**: Replace the values in `firebase-applet-config.json` and `.firebaserc` / `firebase.json` with your project ID and database ID.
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

### 2. Install Dependencies

```bash
git clone <your-github-repo-url>
cd campusfind
npm install
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env` and set your keys:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for smart matching) | Server-side Gemini API key used by `POST /api/match` |
| `APP_URL` | Optional | Public URL of the deployed application |
| `PORT` | Optional | Server port (defaults to `3000`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | SMTP credentials for real outbound email notifications; falls back to in-app logging when omitted |
| `VITE_FIREBASE_*` | Optional | Overrides `firebase-applet-config.json` for Firebase Auth/Firestore |

### 4. Run the Application

```bash
# Development (Express API + Vite middleware on port 3000)
npm run dev

# Type-check & security rules check
npm run lint
npm run lint:rules

# Production build & start
npm run build
npm start
```

---

## API Endpoints (`server.ts`)

- `GET /api/health` — Service health check (`{ ok: true }`)
- `POST /api/uploads` — Validates and saves base64 JPEG/PNG/WebP photos (up to 4 MB) to `/uploads`
- `POST /api/match` — Runs multimodal item similarity matching via `@google/genai`
- `POST /api/notify` — Dispatches outbound notification emails via SMTP when configured
