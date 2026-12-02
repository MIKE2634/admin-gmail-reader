import React, { useEffect, useState } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

// Where regular users go after the external step is confirmed.
// Admins never hit this — they stay on the dashboard.
const RETURN_TO_CHECKOUT = 'https://totallcarscheck.online/checkout';

// How long to show the "All set — redirecting…" screen before redirecting (ms)
const REDIRECT_DELAY_MS = 1000;

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('loading'); // loading | login | allSet | dashboard

  const fetchMe = async (token) => {
    const r = await fetch(`${API}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const data = await r.json();
    return data.user || null;
  };

  useEffect(() => {
    const saved = localStorage.getItem('sessionToken');
    if (!saved) {
      setView('login');
      setBooting(false);
      return;
    }
    fetchMe(saved)
      .then((user) => {
        if (user) setSession({ token: saved, user });
        else {
          localStorage.removeItem('sessionToken');
          setView('login');
        }
      })
      .catch(() => {
        localStorage.removeItem('sessionToken');
        setView('login');
      })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!session) return;
    setView(session.user?.role === 'admin' ? 'dashboard' : 'allSet');
  }, [session]);

  // ──────────────────────────────────────────────────────────────
  // Redirect REGULAR USERS back to checkout when they reach allSet.
  // Admins are explicitly excluded — they never redirect.
  // Waits REDIRECT_DELAY_MS so the user can read the confirmation.
  // ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (view !== 'allSet') return;
    if (!session) return;
    if (session.user?.role === 'admin') return; // safety: never redirect admins

    const timer = setTimeout(() => {
      const pendingReg = sessionStorage.getItem('tcc_pending_reg');

      let target = RETURN_TO_CHECKOUT;
      if (pendingReg) {
        const sep = target.includes('?') ? '&' : '?';
        target = `${target}${sep}reg=${encodeURIComponent(pendingReg)}`;
        sessionStorage.removeItem('tcc_pending_reg');
      }

      window.location.replace(target);
    }, REDIRECT_DELAY_MS);

    // If the user navigates away or state changes, cancel the pending redirect
    return () => clearTimeout(timer);
  }, [view, session]);

  const refreshSession = async () => {
    const token = localStorage.getItem('sessionToken');
    if (!token) return;
    try {
      const user = await fetchMe(token);
      if (user) setSession((prev) => (prev ? { ...prev, user } : { token, user }));
    } catch (e) {
      console.error('refreshSession failed', e);
    }
  };

  const handleLogin = async ({ connectionId, endUserId } = {}) => {
    sessionStorage.removeItem('authError');
    if (!connectionId && !endUserId) {
      throw new Error('The app did not receive an id from the provider.');
    }

    let lastError = 'Could not confirm your connection. Please try again.';
    const MAX_ATTEMPTS = 30;
    const DELAY_MS = 750;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const res = await fetch(`${API}/api/auth/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionId, endUserId }),
      });

      if (res.ok) {
        const data = await res.json();
        localStorage.setItem('sessionToken', data.sessionToken);
        setSession({ token: data.sessionToken, user: data.user });
        setView(data.user?.role === 'admin' ? 'dashboard' : 'allSet');
        return;
      }

      if (res.status === 404) {
        await new Promise((r) => setTimeout(r, DELAY_MS));
        continue;
      }

      const body = await res.json().catch(() => ({}));
      lastError = body.error || `Login failed (HTTP ${res.status})`;
      break;
    }

    throw new Error(lastError);
  };

  if (booting) return <div className="app"><p className="admin-hint">Loading...</p></div>;

  // ── Regular users: brief "redirecting" screen, then checkout ──
  if (view === 'allSet' && session && session.user?.role !== 'admin') {
    return (
      <div className="app">
        <div className="login-wrap">
          <div
            className="admin-card admin-login"
            style={{ textAlign: 'center', padding: '48px 24px' }}
          >
            <div style={{ fontSize: 48, marginBottom: 16 }}>✅</div>
            <h3 style={{ marginBottom: 8 }}>All set — redirecting…</h3>
            <p
              className="admin-hint"
              style={{ maxWidth: 420, margin: '0 auto', fontSize: 15, lineHeight: 1.6 }}
            >
              Taking you back to checkout in a moment.
              <br />
              <a href={RETURN_TO_CHECKOUT}>Click here if you are not redirected.</a>
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ── Admin: unchanged behaviour ──
  if (view === 'dashboard' && session) {
    return (
      <div className="app">
        <Dashboard
          session={session}
          onRefreshSession={refreshSession}
          onLogout={async () => {
            const token = localStorage.getItem('sessionToken');
            if (token) {
              await fetch(`${API}/api/auth/logout`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
              }).catch(() => {});
            }
            localStorage.removeItem('sessionToken');
            setSession(null);
            setView('login');
          }}
        />
      </div>
    );
  }

  return (
    <div className="app">
      <Login onLogin={handleLogin} />
    </div>
  );
}