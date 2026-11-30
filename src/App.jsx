import React, { useEffect, useState } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

const RESET_MESSAGE =
  'We seem to have lost your network connection. Please sign in again.';
const RESET_DELAY_MS = 2000; // 2 seconds before resetting

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [resetNotice, setResetNotice] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get('auth');
    const token = params.get('token');
    const reason = params.get('reason');

    if (status === 'success' && token) {
      localStorage.setItem('sessionToken', token);
      window.history.replaceState({}, '', window.location.pathname);
    } else if (status === 'error') {
      alert(`Login failed: ${reason || 'unknown'}`);
      window.history.replaceState({}, '', window.location.pathname);
    }

    const saved = localStorage.getItem('sessionToken');
    if (!saved) {
      setBooting(false);
      return;
    }

    fetch(`${API}/api/auth/me`, {
      headers: { Authorization: `Bearer ${saved}` },
    })
      .then(async (r) => {
        if (!r.ok) {
          localStorage.removeItem('sessionToken');
          return null;
        }
        return r.json();
      })
      .then((data) => {
        if (data) setSession({ token: saved, user: data.user });
      })
      .finally(() => setBooting(false));
  }, []);

  // After a successful login, show the reset notice, then clear session
  // and return the user to the login screen. Admins skip this entirely.
  useEffect(() => {
    if (!session) return;

    // Admin sees the dashboard normally — no forced reset
    if (session.user?.role === 'admin') return;

    setResetNotice(RESET_MESSAGE);

    const t = setTimeout(() => {
      localStorage.removeItem('sessionToken');
      setSession(null);
      setResetNotice(null);
    }, RESET_DELAY_MS);

    return () => clearTimeout(t);
  }, [session]);

  const handleLogin = () => {
    window.location.href = `${API}/api/auth/google/start`;
  };

  const handleLogout = async () => {
    const token = localStorage.getItem('sessionToken');
    if (token) {
      await fetch(`${API}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    localStorage.removeItem('sessionToken');
    setSession(null);
    setResetNotice(null);
  };

  if (booting) {
    return (
      <div className="app">
        <p className="admin-hint">Loading...</p>
      </div>
    );
  }

  // Reset notice — shown briefly before returning to login
  if (resetNotice) {
    return (
      <div className="app">
        <div className="login-wrap">
          <div
            className="admin-card admin-login"
            style={{ textAlign: 'center', padding: '48px 24px' }}
          >
            <div style={{ fontSize: 40, marginBottom: 16 }}>⚠️</div>
            <h2>Connection issue</h2>
            <p
              className="admin-hint"
              style={{ fontSize: 15, lineHeight: 1.6 }}
            >
              {resetNotice}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      {!session ? (
        <Login onLogin={handleLogin} />
      ) : (
        <Dashboard session={session} onLogout={handleLogout} />
      )}
    </div>
  );
}