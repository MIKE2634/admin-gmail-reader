# Gmail Reader (Internal)

An internal web app that lets users sign in with Google and read their own Gmail inbox, while admins can see every connected user in the same container and open any user's inbox.

Built with **React + Vite** on the frontend and **Express + googleapis** on the backend. Designed to be portable to **Cloudflare Workers + D1**.

---

## What it does

- **Google sign-in** — users log in with their Google account.
- **Read-only Gmail access** — the app requests `gmail.readonly` and shows the 10 most recent inbox messages (subject, sender, date, snippet).
- **Sessions** — the backend creates an opaque session token per login; the frontend stores it in `localStorage`.
- **Container model** — every user who logs in joins the same logical container (`default`).
- **Admin view** — any email listed in `ADMIN_EMAILS` can see every user in the container and view their inbox, using the refresh token the user granted at login.
- **Per-user isolation** — regular users can only read their own inbox. The backend enforces this on every request; the frontend cannot bypass it.

---

## Project structure

```
gmail-reader/
├── src/                        # React frontend (Vite)
│   ├── components/
│   │   ├── Login.jsx           # "Continue with Google" button
│   │   ├── Dashboard.jsx       # Wrapper: shows Inbox + AdminPanel
│   │   ├── Inbox.jsx           # Current user's inbox
│   │   └── AdminPanel.jsx      # Admin: user list + view any inbox
│   ├── App.jsx                 # Session bootstrap + routing
│   ├── App.css                 # All styles
│   └── main.jsx                # Entry point (GoogleOAuthProvider)
├── server/
│   ├── index.js                # Express backend
│   ├── .env                    # Local secrets (git-ignored)
│   └── service-account.json    # Optional, for future Workspace use (git-ignored)
├── package.json
├── vite.config.js
└── README.md
```

---

## How the auth flow works

1. User clicks **Continue with Google** on the login screen.
2. `@react-oauth/google` opens Google's consent popup with `flow: 'auth-code'` and the scopes `openid email profile gmail.readonly`.
3. On success, the frontend receives a one-time `code` and POSTs it to `/api/auth/google/exchange`.
4. The backend exchanges the `code` for `access_token` + `refresh_token` + `id_token` using the client secret.
5. The backend reads the user's email from the `id_token`, upserts the user, stores their **refresh token**, and creates a session.
6. The frontend stores the session token in `localStorage` and calls `/api/auth/me` on every reload to restore the session.

The **refresh token** is what makes the admin feature possible: after a user's first login, the backend can read their Gmail at any time — even when the user is offline — because the user already granted `gmail.readonly`.

A second path (`/api/auth/google/start` → `/api/auth/google/callback`) exists for a full-page redirect flow, but the popup flow is what the current frontend uses.

---

## Environment variables (`server/.env`)

```env
PORT=4000
FRONTEND_URL=http://localhost:5173
BACKEND_URL=http://localhost:4000

GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=xxxxx
GOOGLE_REDIRECT_URI=http://localhost:4000/api/auth/google/callback

ADMIN_EMAILS=you@gmail.com
```

`ADMIN_EMAILS` is a comma-separated list. Any email in this list gets `role: 'admin'` at login and can use the admin panel.

---

## Google Cloud Console setup

1. Create a project at https://console.cloud.google.com.
2. **APIs & Services → Library** → enable **Gmail API**.
3. **APIs & Services → OAuth consent screen**:
   - User type: **External** (for `@gmail.com` testing)
   - Add yourself as a **Test user**
   - Add the scope `https://www.googleapis.com/auth/gmail.readonly`
4. **APIs & Services → Credentials → Create OAuth client ID**:
   - Type: **Web application**
   - **Authorized JavaScript origins**: `http://localhost:5173`
   - **Authorized redirect URIs**: `http://localhost:4000/api/auth/google/callback`
5. Copy the **Client ID** and **Client Secret** into `server/.env`.

While the app stays in **Testing** status, users will see Google's "app not verified" warning and must click through it. That is a Google policy for sensitive scopes and cannot be removed without verification (which requires a privacy policy, domain verification, and possibly a security assessment).

---

## Running locally

### 1. Install

```powershell
npm install
```

### 2. Start both frontend and backend

```powershell
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:4000

### 3. Sign in

Open http://localhost:5173 in an incognito window and click **Continue with Google**. Grant the Gmail read permission once.

### 4. Test the admin panel

Sign in with **two different Google accounts**:

1. First with the email listed in `ADMIN_EMAILS` → you see your own inbox + the admin panel (one user: yourself).
2. Log out. Sign in with a second account → that user sees only their own inbox.
3. Log back in as the admin → the admin panel now lists both users. Click **View** next to the second user to read their inbox.

---

## Available scripts

```json
"dev":       "concurrently \"npm:dev:client\" \"npm:dev:server\"",
"dev:client":"vite",
"dev:server":"node --watch server/index.js",
"build":     "vite build",
"preview":   "vite preview"
```

---

## Security notes

- **`server/.env` and `server/service-account.json` must never be committed.** Both are listed in `.gitignore`.
- The Client Secret lives **only on the backend**. It is never bundled into the frontend.
- Sessions are opaque random tokens stored in memory. In production, replace with signed JWTs or a persistent store.
- The in-memory `Map`s for `users` and `sessions` reset on every backend restart. This is fine for local development; see the Cloudflare section for the persistent design.

---

## Known limitations

- **Testing mode only.** `gmail.readonly` is a restricted scope, so Google shows an "unverified app" warning to every new user. Removing it requires publishing the app and passing Google's verification.
- **Refresh tokens expire after 7 days** while the OAuth consent screen is in Testing status. Users need to sign in again after that. Publishing the app removes this limit.
- **No Workspace required.** The app works with personal `@gmail.com` accounts because each user authorizes their own inbox.
- **Admins can only see users who have logged in.** If a user never signs in, the admin has no refresh token for them — this is by design and enforced by Google.
- **In-memory storage.** Users and sessions vanish when the backend restarts.

---

## Roadmap: Cloudflare deployment

The current backend is Express + `googleapis`, which runs locally but not directly on Cloudflare Workers. The migration plan:

1. **Frontend** — deploy the Vite build to Cloudflare Pages (or Workers static assets). No code changes beyond the API base URL.
2. **Backend** — port `server/index.js` to a Worker:
   - Replace `googleapis` SDK calls with `jose` (JWT signing) + `fetch` to the Gmail REST API.
   - Replace `fs.readFileSync('service-account.json')` with `JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT)`.
   - Replace `Map` stores with **D1** tables (`users`, `sessions`, `gmail_tokens`).
   - Store all secrets with `wrangler secret put`.
3. **OAuth redirect URI** — add the Worker URL to the Google Cloud Console OAuth client.

The permission model (container + role) stays exactly the same; only the storage and runtime change.

---

## Why not domain-wide delegation?

Google Workspace supports **domain-wide delegation**, where a service account can impersonate any user in the domain. That would let an admin read every inbox without each user logging in. It is **not used here** because:

- It requires a real Google Workspace domain with a super admin.
- It cannot be used with personal `@gmail.com` accounts.
- It grants the service account access to the entire domain, which is a much larger security surface.

The per-user OAuth model used here is safer and works for any Google account.

---

## License

Internal use only.