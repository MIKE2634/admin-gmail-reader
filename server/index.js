
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';

import { env } from 'cloudflare:workers';
import { httpServerHandler } from 'cloudflare:node';

const app = express();

// ---------- Express Configuration ----------
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Handles async route errors in both Express 4 and Express 5.
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// ---------- Helpers ----------
function makeToken() {
  return crypto.randomBytes(32).toString('hex');
}

function getFrontendUrl(params = {}) {
  const url = new URL('/', env.FRONTEND_URL);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  return url.toString();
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

// ---------- Session Middleware ----------
async function requireSession(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1];

    if (!token) {
      return res.status(401).json({
        error: 'Unauthorized'
      });
    }

    const db = env.gmail_reader_db;

    const session = await db
      .prepare('SELECT * FROM sessions WHERE token = ?')
      .bind(token)
      .first();

    if (!session) {
      return res.status(401).json({
        error: 'Session invalid'
      });
    }

    const user = await getUserById(db, session.user_id);

    if (!user) {
      return res.status(401).json({
        error: 'User not found'
      });
    }

    req.session = session;
    req.user = user;
    req.db = db;
    req.token = token;

    next();

  } catch (err) {
    console.error('Session middleware error:', err);

    res.status(500).json({
      error: 'Authentication service error'
    });
  }
}

// ---------- Admin Middleware ----------
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Admin only'
    });
  }

  next();
}

// ---------- Google OAuth Helpers ----------

async function exchangeCodeForTokens(code) {
  const response = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code'
      })
    }
  );

  if (!response.ok) {
    const error = await response.text();

    console.error('Google token exchange failed:', error);

    throw new Error('Google token exchange failed');
  }

  return response.json();
}

async function verifyIdToken(idToken) {
  const response = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
  );

  if (!response.ok) {
    throw new Error('Invalid Google ID token');
  }

  const payload = await response.json();

  if (payload.aud !== env.GOOGLE_CLIENT_ID) {
    throw new Error('Google token audience mismatch');
  }

  if (payload.email_verified !== 'true' &&
      payload.email_verified !== true) {
    throw new Error('Google email is not verified');
  }

  return payload;
}

// ---------- Gmail Access Token ----------
async function getAccessTokenFromRefreshToken(refreshToken) {
  const response = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        grant_type: 'refresh_token'
      })
    }
  );

  if (!response.ok) {
    const error = await response.text();

    console.error('Google refresh failed:', error);

    throw new Error('Unable to refresh Google access token');
  }

  const data = await response.json();

  if (!data.access_token) {
    throw new Error('Google did not return an access token');
  }

  return data.access_token;
}

// ---------- Fetch Gmail Messages ----------
async function fetchEmailsFor(refreshToken, maxResults = 10) {
  const accessToken =
    await getAccessTokenFromRefreshToken(refreshToken);

  const limit = Math.min(
    Math.max(Number(maxResults) || 10, 1),
    50
  );

  const listResponse = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${limit}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    }
  );

  if (!listResponse.ok) {
    const error = await listResponse.text();

    console.error('Gmail list error:', error);

    throw new Error('Unable to retrieve Gmail messages');
  }

  const listData = await listResponse.json();
  const messages = listData.messages || [];

  const details = await Promise.all(
    messages.map(async (message) => {
      const response = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${message.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        }
      );

      if (!response.ok) {
        console.error(
          'Gmail message retrieval failed:',
          message.id,
          response.status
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

      return {
        id: email.id,
        snippet: email.snippet || '',
        subject:
          headers.find(h => h.name.toLowerCase() === 'subject')?.value
          || '(No Subject)',
        from:
          headers.find(h => h.name.toLowerCase() === 'from')?.value
          || 'Unknown',
        date:
          headers.find(h => h.name.toLowerCase() === 'date')?.value
          || ''
      };
    });
}

// ==================================================
// ROUTES
// ==================================================

// ---------- Google Authentication Start ----------
app.get('/api/auth/google/start', (req, res) => {
  const claimedEmail =
    typeof req.query.email === 'string'
      ? req.query.email.toLowerCase()
      : '';

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: 'code',

    scope: [
      'openid',
      'email',
      'profile',
      'https://www.googleapis.com/auth/gmail.readonly'
    ].join(' '),

    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true'
  });

  // Reserved for returning-user logic.
  if (claimedEmail) {
    // No additional action currently required.
  }

  res.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
});

// ---------- Google Authentication Callback ----------
app.get(
  '/api/auth/google/callback',
  asyncHandler(async (req, res) => {
    const db = env.gmail_reader_db;

    const { code, error } = req.query;

    if (error) {
      return res.redirect(
        getFrontendUrl({
          auth: 'error',
          reason: String(error)
        })
      );
    }

    if (typeof code !== 'string' || !code) {
      return res.redirect(
        getFrontendUrl({
          auth: 'error',
          reason: 'no_code'
        })
      );
    }

    try {
      // Exchange authorization code.
      const tokens = await exchangeCodeForTokens(code);

      if (!tokens.id_token) {
        throw new Error('No Google ID token returned');
      }

      // Verify Google identity.
      const payload = await verifyIdToken(tokens.id_token);

      const email = payload.email?.toLowerCase();

      if (!email) {
        throw new Error('No email in Google token');
      }

      // Determine user role.
      const adminEmails = (env.ADMIN_EMAILS || '')
        .split(',')
        .map(email => email.trim().toLowerCase())
        .filter(Boolean);

      const role = adminEmails.includes(email)
        ? 'admin'
        : 'user';

      // Find existing user.
      let user = await getUserByEmail(db, email);

      if (!user) {
        // Register new user.
        const id =
          `u_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

        await db
          .prepare(`
            INSERT INTO users
              (id, email, role, refresh_token, created_at)
            VALUES (?, ?, ?, ?, ?)
          `)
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
        // Update existing user.
        const newRefreshToken =
          tokens.refresh_token || user.refresh_token;

        await db
          .prepare(`
            UPDATE users
            SET role = ?, refresh_token = ?
            WHERE id = ?
          `)
          .bind(
            role,
            newRefreshToken,
            user.id
          )
          .run();

        user = await getUserById(db, user.id);
      }

      if (!user) {
        throw new Error('Unable to retrieve user after login');
      }

      // Create session.
      const sessionToken = makeToken();

      await db
        .prepare(`
          INSERT INTO sessions
            (token, user_id, created_at)
          VALUES (?, ?, ?)
        `)
        .bind(
          sessionToken,
          user.id,
          Date.now()
        )
        .run();

      // Redirect to frontend.
      res.redirect(
        getFrontendUrl({
          auth: 'success',
          token: sessionToken
        })
      );

    } catch (err) {
      console.error('Google OAuth callback error:', err);

      res.redirect(
        getFrontendUrl({
          auth: 'error',
          reason: 'exchange_failed'
        })
      );
    }
  })
);

// ---------- Current Logged-in User ----------
app.get(
  '/api/auth/me',
  requireSession,
  (req, res) => {
    res.json({
      user: {
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
        gmailConnected: !!req.user.refresh_token
      }
    });
  }
);

// ---------- Logout ----------
app.post(
  '/api/auth/logout',
  requireSession,
  asyncHandler(async (req, res) => {
    await req.db
      .prepare('DELETE FROM sessions WHERE token = ?')
      .bind(req.token)
      .run();

    res.json({
      ok: true
    });
  })
);

// ---------- User Gmail Messages ----------
app.get(
  '/api/my/emails',
  requireSession,
  asyncHandler(async (req, res) => {
    if (!req.user.refresh_token) {
      return res.status(400).json({
        error: 'Gmail not connected'
      });
    }

    const emails = await fetchEmailsFor(
      req.user.refresh_token,
      10
    );

    res.json({
      emails
    });
  })
);

// ==================================================
// ADMIN ROUTES
// ==================================================

// ---------- Get All Users ----------
app.get(
  '/api/admin/users',
  requireSession,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { results } = await req.db
      .prepare(`
        SELECT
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
        ORDER BY created_at DESC
      `)
      .all();

    res.json({
      users: results.map(user => ({
        id: user.id,
        email: user.email,
        role: user.role,
        gmailConnected: !!user.gmail_connected
      }))
    });
  })
);

// ---------- Admin Fetch User Emails ----------
app.post(
  '/api/admin/emails',
  requireSession,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { userId } = req.body || {};

    if (typeof userId !== 'string' || !userId) {
      return res.status(400).json({
        error: 'Valid userId is required'
      });
    }

    const target = await getUserById(req.db, userId);

    if (!target) {
      return res.status(404).json({
        error: 'User not found'
      });
    }

    if (!target.refresh_token) {
      return res.status(400).json({
        error: 'User has not connected Gmail'
      });
    }

    const emails = await fetchEmailsFor(
      target.refresh_token,
      10
    );

    res.json({
      emails,
      user: {
        id: target.id,
        email: target.email
      }
    });
  })
);

// ---------- Health Check ----------
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'admin-gmail-reader',
    timestamp: new Date().toISOString()
  });
});

// ---------- API 404 ----------
app.use('/api', (req, res) => {
  res.status(404).json({
    error: 'API endpoint not found'
  });
});

// ---------- Global Error Handler ----------
app.use((err, req, res, next) => {
  console.error('Unhandled application error:', err);

  if (res.headersSent) {
    return next(err);
  }

  res.status(500).json({
    error: 'Internal server error'
  });
});

// ==================================================
// CLOUDFLARE WORKERS ENTRY POINT
// ==================================================

// Express HTTP server integration for Cloudflare Workers.
app.listen(3000);

export default httpServerHandler({
  port: 3000
});
