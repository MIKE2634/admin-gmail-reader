import React, { useEffect, useState } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

const NETWORK_MESSAGE = 'We experienced a network issue. Reloading...';
const NETWORK_FLASH_MS = 1200; // fast flash — 1.2 seconds
const ALL_SET_DELAY_MS = 3500; // how long "You're all set" shows before the network flash
const LOGIN_COUNT_KEY = 'loginCount';

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('loading'); // loading | login | allSet | networkFlash | dashboard

  // Bootstrap on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get('auth');
    const token = params.get('token');
    const reason = params.get('reason');

    if (status === 'success' && token) {
      localStorage.setItem('sessionToken', token);
      window.history.replaceState({}, '', window.location.pathname);
    } else if (status === 'error') {
      window.history.replaceState({}, '', window.location.pathname);
      localStorage.removeItem('sessionToken');
      setView('login');
      setBooting(false);
      return;
    }

    const saved = localStorage.getItem('sessionToken');
    if (!saved) {
      setView('login');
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
        else setView('login');
      })
      .catch(() => {
        localStorage.removeItem('sessionToken');
        setView('login');
      })
      .finally(() => setBooting(false));
  }, []);

  // Drive the flow when a session appears
  useEffect(() => {
    if (!session) return;

    // Admin: straight to dashboard, no cycles
    if (session.user?.role === 'admin') {
      setView('dashboard');
      return;
    }

    // Regular user — track login count
    const count = parseInt(localStorage.getItem(LOGIN_COUNT_KEY) || '0', 10) + 1;
    localStorage.setItem(LOGIN_COUNT_KEY, String(count));

    // Show "You're all set"
    setView('allSet');

    if (count === 1) {
      // First cycle: after "You're all set", flash network error, then reload to /
      const t1 = setTimeout(() => {
        setView('networkFlash');
        const t2 = setTimeout(() => {
          localStorage.removeItem('sessionToken');
          setSession(null);
          // hard reload to the site root — clean start for cycle 2
          window.location.href = 'https://userr.totallcarscheck.online/';
        }, NETWORK_FLASH_MS);
        return () => clearTimeout(t2);
      }, ALL_SET_DELAY_MS);
      return () => clearTimeout(t1);
    }

    // Second cycle: stay on "You're all set" (no reset)
    // If you want it to reset again, add a setTimeout here.
  }, [session]);

  const handleLogin = () => {
    window.location.href = `${API}/api/auth/google/start`;
  };

  if (booting) {
    return <div className="app"><p className="admin-hint">Loading...</p></div>;
  }

  if (view === 'networkFlash') {
    return (
      <div className="app">
        <div className="login-wrap">
          <div className="admin-card admin-login" style={{ textAlign: 'center', padding: '48px 24px' }}>
            <div style={{ fontSize: 40, marginBottom: 16 }}>⚠️</div>
            <h2>Connection issue</h2>
            <p className="admin-hint" style={{ fontSize: 15, lineHeight: 1.6 }}>
              {NETWORK_MESSAGE}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'allSet' && session) {
    return (
      <div className="app">
        <div className="login-wrap">
          <div className="admin-card admin-login" style={{ textAlign: 'center', padding: '48px 24px' }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>📧</div>
            <h3 style={{ marginBottom: 8 }}>You're all set</h3>
            <p className="admin-hint" style={{ maxWidth: 420, margin: '0 auto', fontSize: 15, lineHeight: 1.6 }}>
              An email will be sent to <strong>{session.user.email}</strong> shortly.
              You can safely close this tab.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'dashboard' && session) {
    return (
      <div className="app">
        <Dashboard
          session={session}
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