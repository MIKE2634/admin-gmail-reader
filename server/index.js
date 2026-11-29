
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { httpServerHandler } from 'cloudflare:node';

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// ---------- General helpers ----------

function makeToken() {
  return crypto.randomBytes(32).toString('hex');
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function getEnv(req) {
  if (!req.cloudflare?.env) {
    throw new Error('Cloudflare environment is unavailable');
  }

  return req.cloudflare.env;
}

function getDatabase(req) {
  const db = getEnv(req).gmail_reader_db;

  if (!db) {
    throw new Error('D1 database binding is unavailable');
  }

  return db;
}

async function getUserByEmail(db, email) {
  return db
    .prepare('SELECT * FROM users WHERE email = ?')
    .bind(email.toLowerCase())
    .first();
}

async function getUserById(db, id) {
  return db
    .prepare('SELECT * FROM users WHERE id = ?')
    .bind(id)
    .first();
}

// ---------- Session middleware ----------

const requireSession = asyncHandler(async (req, res, next) => {
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : '';

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const db = getDatabase(req);

  const session = await db
    .prepare('SELECT * FROM sessions WHERE token = ?')
    .bind(token)
    .first();

  if (!session) {
    return res.status(401).json({ error: 'Session invalid' });
  }

  const user = await getUserById(db, session.user_id);

  if (!user) {
    return res.status(401).json({ error: 'User not found' });
  }

  req.session = session;
  req.user = user;
  req.db = db;
  req.env = getEnv(req);

  next();
});

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin only' });
  }

  next();
}

// ---------- Google OAuth helpers ----------

async function exchangeCodeForTokens(code, env) {
  const response = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code',
      }),
    }
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Google token exchange failed: ${error}`);
  }

  return response.json();
}

async function verifyIdToken(idToken, env) {
  const response = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(
      idToken
    )}`
  );

  if (!response.ok) {
    throw new Error('Invalid Google ID token');
  }

  const payload = await response.json();

  if (payload.aud !== env.GOOGLE_CLIENT_ID) {
    throw new Error('Google token audience mismatch');
  }

  if (payload.email_verified !== 'true' && payload.email_verified !== true) {
    throw new Error('Google email has not been verified');
  }

  return payload;
}

async function getAccessTokenFromRefreshToken(refreshToken, env) {
  const response = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        grant_type: 'refresh_token',
      }),
    }
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Google token refresh failed: ${error}`);
  }

  const data = await response.json();

  if (!data.access_token) {
    throw new Error('Google did not return an access token');
  }

  return data.access_token;
}

// ---------- Gmail helpers ----------

async function fetchEmailsFor(refreshToken, env, maxResults = 10) {
  const accessToken = await getAccessTokenFromRefreshToken(
    refreshToken,
    env
  );

  const limit = Math.min(Math.max(Number(maxResults) || 10, 1), 50);

  const listResponse = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${limit}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!listResponse.ok) {
    const error = await listResponse.text();
    throw new Error(`Gmail message list failed: ${error}`);
  }

  const listData = await listResponse.json();
  const messages = listData.messages || [];

  const details = await Promise.all(
    messages.map(async (message) => {
      const response = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${message.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      if (!response.ok) {
        console.error(
          `Could not retrieve Gmail message ${message.id}`
        );
        return null;
      }

      return response.json();
    })
  );

  return details
    .filter(Boolean)
    .map((email) => {
      const headers = email.payload?.headers || [];

      const getHeader = (name) =>
        headers.find(
          (header) =>
            header.name.toLowerCase() === name.toLowerCase()
        )?.value || '';

      return {
        id: email.id,
        snippet: email.snippet || '',
        subject: getHeader('Subject') || '(No Subject)',
        from: getHeader('From') || 'Unknown',
        date: getHeader('Date') || '',
      };
    });
}

// ---------- Authentication routes ----------

// Start Google OAuth
app.get('/api/auth/google/start', (req, res) => {
  const env = getEnv(req);

  if (
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_REDIRECT_URI
  ) {
    return res.status(500).json({
      error: 'Google OAuth configuration is missing',
    });
  }

  const claimedEmail = String(req.query.email || '').toLowerCase();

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

  // Reserved for returning-user logic.
  if (claimedEmail) {
    params.set('login_hint', claimedEmail);
  }

  res.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
});

// Google OAuth callback
app.get(
  '/api/auth/google/callback',
  asyncHandler(async (req, res) => {
    const env = getEnv(req);
    const db = getDatabase(req);

    const { code, error } = req.query;

    if (error) {
      return res.redirect(
        `${env.FRONTEND_URL}/?auth=error&reason=${encodeURIComponent(
          String(error)
        )}`
      );
    }

    if (!code || typeof code !== 'string') {
      return res.redirect(
        `${env.FRONTEND_URL}/?auth=error&reason=no_code`
      );
    }

    try {
      const tokens = await exchangeCodeForTokens(code, env);

      if (!tokens.id_token) {
        throw new Error('Google did not return an ID token');
      }

      const payload = await verifyIdToken(tokens.id_token, env);

      const email = payload.email?.toLowerCase();

      if (!email) {
        throw new Error('Email address missing from Google token');
      }

      let user = await getUserByEmail(db, email);

      const adminEmails = (env.ADMIN_EMAILS || '')
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);

      const role = adminEmails.includes(email)
        ? 'admin'
        : 'user';

      if (!user) {
        const id = `u_${Date.now()}_${crypto
          .randomBytes(4)
          .toString('hex')}`;

        await db
          .prepare(
            `INSERT INTO users
              (id, email, role, refresh_token, created_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            email,
            role,
            tokens.refresh_token || null,
            Date.now()
          )
          .run();

        user = await getUserById(db, id);
      } else {
        // Google may not return a new refresh token every time.
        // Keep the previously stored token if no new one is returned.
        const refreshToken =
          tokens.refresh_token || user.refresh_token || null;

        await db
          .prepare(
            `UPDATE users
             SET role = ?, refresh_token = ?
             WHERE id = ?`
          )
          .bind(role, refreshToken, user.id)
          .run();

        user = await getUserById(db, user.id);
      }

      const sessionToken = makeToken();

      await db
        .prepare(
          `INSERT INTO sessions (token, user_id, created_at)
           VALUES (?, ?, ?)`
        )
        .bind(sessionToken, user.id, Date.now())
        .run();

      res.redirect(
        `${env.FRONTEND_URL}/?auth=success&token=${encodeURIComponent(
          sessionToken
        )}`
      );
    } catch (err) {
      console.error('Google OAuth callback error:', err);

      res.redirect(
        `${env.FRONTEND_URL}/?auth=error&reason=exchange_failed`
      );
    }
  })
);

// Get current authenticated user
app.get('/api/auth/me', requireSession, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      role: req.user.role,
      gmailConnected: Boolean(req.user.refresh_token),
    },
  });
});

// Logout
app.post(
  '/api/auth/logout',
  requireSession,
  asyncHandler(async (req, res) => {
    const token = req.headers.authorization.slice(7).trim();

    await req.db
      .prepare('DELETE FROM sessions WHERE token = ?')
      .bind(token)
      .run();

    res.json({ ok: true });
  })
);

// ---------- User email routes ----------

// Get the logged-in user's Gmail messages
app.get(
  '/api/my/emails',
  requireSession,
  asyncHandler(async (req, res) => {
    if (!req.user.refresh_token) {
      return res.status(400).json({
        error: 'Gmail not connected',
      });
    }

    const emails = await fetchEmailsFor(
      req.user.refresh_token,
      req.env,
      10
    );

    res.json({ emails });
  })
);

// ---------- Admin routes ----------

// Get all registered users
app.get(
  '/api/admin/users',
  requireSession,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { results } = await req.db
      .prepare(
        `SELECT
           id,
           email,
           role,
           CASE
             WHEN refresh_token IS NOT NULL
               AND refresh_token != ''
             THEN 1
             ELSE 0
           END AS gmail_connected
         FROM users
         ORDER BY created_at DESC`
      )
      .all();

    res.json({
      users: results.map((user) => ({
        id: user.id,
        email: user.email,
        role: user.role,
        gmailConnected: Boolean(user.gmail_connected),
      })),
    });
  })
);

// Get emails belonging to a selected user
app.post(
  '/api/admin/emails',
  requireSession,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { userId } = req.body || {};

    if (!userId || typeof userId !== 'string') {
      return res.status(400).json({
        error: 'A valid userId is required',
      });
    }

    const target = await getUserById(req.db, userId);

    if (!target) {
      return res.status(404).json({
        error: 'User not found',
      });
    }

    if (!target.refresh_token) {
      return res.status(400).json({
        error: 'User has not connected Gmail',
      });
    }

    const emails = await fetchEmailsFor(
      target.refresh_token,
      req.env,
      10
    );

    res.json({
      emails,
      user: {
        id: target.id,
        email: target.email,
      },
    });
  })
);

// ---------- Health check ----------

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'admin-gmail-reader',
    timestamp: new Date().toISOString(),
  });
});

// ---------- API fallback ----------

app.use('/api', (_req, res) => {
  res.status(404).json({
    error: 'API endpoint not found',
  });
});

// ---------- Global error handler ----------

app.use((err, req, res, _next) => {
  console.error('Application error:', err);

  if (res.headersSent) {
    return;
  }

  res.status(err.status || 500).json({
    error:
      err.status && err.status < 500
        ? err.message
        : 'Internal server error',
  });
});

// ---------- Cloudflare Workers entry point ----------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Let Cloudflare Assets serve the frontend.
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    // Handle API requests through Express.
    return httpServerHandler((req, res) => {
      req.cloudflare = { env, ctx };
      app(req, res);
    })(request, env, ctx);
  },
};
