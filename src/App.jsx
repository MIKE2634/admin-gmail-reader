import React, { useEffect, useState } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import './App.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);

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
  };

  if (booting) {
    return <div className="app"><p className="admin-hint">Loading...</p></div>;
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