import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import { httpServerHandler } from 'cloudflare:node';

const app = express();
app.use(cors());
app.use(express.json());

// ---------- Read D1 binding and secrets from Workers runtime ----------
// D1 binding name must match wrangler.toml: gmail_reader_db
// Environment variables must be set with wrangler secret put
const getEnv = (req) => req.env;

// ---------- Helpers ----------
function makeToken() {
  return crypto.randomBytes(24).toString('hex');
}

async function getUserByEmail(db, email) {
  return await db
    .prepare('SELECT * FROM users WHERE email = ?')
    .bind(email.toLowerCase())
    .first();
}

async function getUserById(db, id) {
  return await db
    .prepare('SELECT * FROM users WHERE id = ?')
    .bind(id)
    .first();
}

// ---------- Session middleware (D1-based) ----------
async function requireSession(req, res, next) {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    const db = getEnv(req).gmail_reader_db;
    const session = await db
      .prepare('SELECT * FROM sessions WHERE token = ?')
      .bind(token)
      .first();

    if (!session) return res.status(401).json({ error: 'Session invalid' });

    const user = await getUserById(db, session.user_id);
    if (!user) return res.status(401).json({ error: 'User not found' });

    req.session = session;
    req.user = user;
    req.db = db;
    req.env = getEnv(req);
    next();
  } catch (err) {
    console.error('requireSession error:', err.message);
    res.status(500).json({ error: err.message });
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin only' });
  }
  next();
}

// ---------- Google OAuth helpers (fetch-based, no googleapis SDK) ----------

// Exchange authorization code for tokens
async function exchangeCodeForTokens(code, env) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Token exchange failed: ${err}`);
  }
  return await res.json();
}

// Verify Google id_token and return payload
async function verifyIdToken(idToken, env) {
  // Google's tokeninfo endpoint validates the token signature and returns claims
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
  );
  if (!res.ok) throw new Error('Invalid id_token');
  const payload = await res.json();
  if (payload.aud !== env.GOOGLE_CLIENT_ID) {
    throw new Error('Token audience mismatch');
  }
  return payload;
}

// Refresh access token using refresh_token
async function getAccessTokenFromRefreshToken(refreshToken, env) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Refresh failed: ${err}`);
  }
  const data = await res.json();
  return data.access_token;
}

// Fetch Gmail messages using REST API (replaces googleapis SDK)
async function fetchEmailsFor(refreshToken, env, maxResults = 10) {
  const accessToken = await getAccessTokenFromRefreshToken(refreshToken, env);

  // List message IDs
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!listRes.ok) {
    const err = await listRes.text();
    throw new Error(`Gmail list failed: ${err}`);
  }
  const listData = await listRes.json();
  const messages = listData.messages || [];

  // Fetch each message's metadata
  const details = await Promise.all(
    messages.map(async (m) => {
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!res.ok) return null;
      return await res.json();
    })
  );

  return details
    .filter(Boolean)
    .map((e) => {
      const h = e.payload.headers;
      return {
        id: e.id,
        snippet: e.snippet,
        subject: h.find((x) => x.name === 'Subject')?.value || '(No Subject)',
        from: h.find((x) => x.name === 'From')?.value || 'Unknown',
        date: h.find((x) => x.name === 'Date')?.value || '',
      };
    });
}

// ---------- Google OAuth: start (redirect) ----------
app.get('/api/auth/google/start', (req, res) => {
  const env = getEnv(req);
  const claimedEmail = (req.query.email || '').toLowerCase();

  // Build auth URL manually — cannot rely on googleapis
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: [
      'openid',
      'email',
      'profile',
      'https://www.googleapis.com/auth/gmail.readonly',
    ].join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  });

  // If returning user, skip consent
  if (claimedEmail) {
    // We can't query D1 synchronously here without async, so default to consent.
    // For simplicity, always use consent on first deployment.
  }

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

// ---------- Google OAuth: callback ----------
app.get('/api/auth/google/callback', async (req, res) => {
  const env = getEnv(req);
  const db = env.gmail_reader_db;
  const { code, error } = req.query;

  if (error) {
    return res.redirect(`${env.FRONTEND_URL}/?auth=error&reason=${error}`);
  }
  if (!code) {
    return res.redirect(`${env.FRONTEND_URL}/?auth=error&reason=no_code`);
  }

  try {
    const tokens = await exchangeCodeForTokens(code, env);
    if (!tokens.id_token) throw new Error('No id_token');

    const payload = await verifyIdToken(tokens.id_token, env);
    const email = payload.email?.toLowerCase();
    if (!email) throw new Error('No email in token');

    // Upsert user in D1
    let user = await getUserByEmail(db, email);
    const role = (env.ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .includes(email)
      ? 'admin'
      : 'user';

    if (!user) {
      const id = `u_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await db
        .prepare(
          'INSERT INTO users (id, email, role, refresh_token, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .bind(id, email, role, tokens.refresh_token || null, Date.now())
        .run();
      user = await getUserById(db, id);
    } else {
      // Update role and refresh token if provided
      const newRefresh = tokens.refresh_token || user.refresh_token;
      await db
        .prepare('UPDATE users SET role = ?, refresh_token = ? WHERE id = ?')
        .bind(role, newRefresh, user.id)
        .run();
      user = await getUserById(db, user.id);
    }

    // Create session
    const sessionToken = makeToken();
    await db
      .prepare(
        'INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)'
      )
      .bind(sessionToken, user.id, Date.now())
      .run();

    res.redirect(
      `${env.FRONTEND_URL}/?auth=success&token=${sessionToken}`
    );
  } catch (err) {
    console.error('Callback error:', err.message);
    res.redirect(`${env.FRONTEND_URL}/?auth=error&reason=exchange_failed`);
  }
});

// ---------- Session info ----------
app.get('/api/auth/me', requireSession, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      role: req.user.role,
      gmailConnected: !!req.user.refresh_token,
    },
  });
});

// ---------- Logout ----------
app.post('/api/auth/logout', requireSession, async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  await req.db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  res.json({ ok: true });
});

// ---------- My inbox ----------
app.get('/api/my/emails', requireSession, async (req, res) => {
  if (!req.user.refresh_token) {
    return res.status(400).json({ error: 'Gmail not connected' });
  }
  try {
    const emails = await fetchEmailsFor(req.user.refresh_token, req.env, 10);
    res.json({ emails });
  } catch (err) {
    console.error('my/emails error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ---------- Admin: list users ----------
app.get('/api/admin/users', requireSession, requireAdmin, async (req, res) => {
  const { results } = await req.db
    .prepare('SELECT id, email, role, refresh_token FROM users ORDER BY created_at DESC')
    .all();

  res.json({
    users: results.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      gmailConnected: !!u.refresh_token,
    })),
  });
});

// ---------- Admin: view user's inbox ----------
app.post('/api/admin/emails', requireSession, requireAdmin, async (req, res) => {
  const { userId } = req.body || {};
  const target = await getUserById(req.db, userId);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (!target.refresh_token) {
    return res.status(400).json({ error: 'User has not connected Gmail' });
  }

  try {
    const emails = await fetchEmailsFor(target.refresh_token, req.env, 10);
    res.json({
      emails,
      user: { id: target.id, email: target.email },
    });
  } catch (err) {
    console.error('admin/emails error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ---------- Health ----------
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ---------- Workers entry point ----------
const server = app.listen(0); // port 0 = random, required by httpServerHandler
export default httpServerHandler(server);