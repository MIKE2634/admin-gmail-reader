import React, { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function Inbox({ token }) {
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/my/emails`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setEmails(body.emails || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="admin-card" style={{ marginTop: 24 }}>
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>My Inbox</h3>
        <button className="btn btn-secondary" onClick={load} disabled={loading}>
          {loading ? 'Loading...' : 'Refresh'}
        </button>
      </div>

      {error && <div className="error" style={{ marginTop: 12 }}>{error}</div>}
      {!loading && emails.length === 0 && !error && (
        <p className="admin-empty">No emails found.</p>
      )}

      <ul className="email-list" style={{ marginTop: 16 }}>
        {emails.map((e) => (
          <li key={e.id} className="email-item">
            <div className="email-subject">{e.subject}</div>
            <div className="email-from">{e.from}</div>
            <div className="email-date">{e.date}</div>
            <div className="email-snippet">{e.snippet}...</div>
          </li>
        ))}
      </ul>
    </div>
  );
}