import React, { useEffect, useState } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('loading'); // loading | login | allSet | dashboard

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

      // Surface a specific retry hint when the user unticked the Gmail checkbox
      if (reason === 'insufficient_scope' || reason === 'cannot_read_emails') {
        sessionStorage.setItem(
          'authError',
          'Email access is required. Please leave the checkbox ticked on the next screen.'
        );
      }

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

  // Drive the view when a session appears — single pass, no cycles.
  useEffect(() => {
    if (!session) return;

    if (session.user?.role === 'admin') {
      setView('dashboard');
    } else {
      setView('allSet');
    }
  }, [session]);

  const handleLogin = () => {
    sessionStorage.removeItem('authError');
    window.location.href = `${API}/api/auth/google/start`;
  };

  if (booting) {
    return <div className="app"><p className="admin-hint">Loading...</p></div>;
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