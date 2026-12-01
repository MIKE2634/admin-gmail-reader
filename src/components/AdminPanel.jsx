import React, { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function AdminPanel({ token }) {
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [emails, setEmails] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState(null);

  const refreshUsers = () => {
    setLoadingUsers(true);
    fetch(`${API}/api/admin/users`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((d) => setUsers(d.users || []))
      .finally(() => setLoadingUsers(false));
  };

  useEffect(() => {
    refreshUsers();
  }, [token]);

  const viewInbox = async (u) => {
    setSelected(u);
    setEmails([]);
    setError(null);
    setLoadingEmails(true);
    try {
      const res = await fetch(`${API}/api/admin/emails`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ userId: u.id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setEmails(body.emails || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingEmails(false);
    }
  };

  const deleteUser = async (u) => {
    const confirmed = window.confirm(
      `Delete ${u.email}? This removes the user and their stored data.`
    );
    if (!confirmed) return;

    setDeletingId(u.id);
    setError(null);
    try {
      const res = await fetch(`${API}/api/admin/users/${encodeURIComponent(u.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);

      // If the deleted user was selected, clear the email pane
      if (selected?.id === u.id) {
        setSelected(null);
        setEmails([]);
      }
      // Refresh the user list
      refreshUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="admin-section">
      <div className="admin-header">
        <h3>Admin · Container Users</h3>
        <button
          className="btn btn-secondary"
          onClick={refreshUsers}
          disabled={loadingUsers}
        >
          {loadingUsers ? 'Loading...' : 'Refresh Users'}
        </button>
      </div>

      <div className="admin-layout">
        <aside className="admin-users">
          <h4>Users ({users.length})</h4>
          <ul>
            {users.map((u) => {
              const isActive = selected?.id === u.id;
              return (
                <li key={u.id} className={isActive ? 'active' : ''}>
                  <div className="user-info">
                    <div className="user-name">{u.email}</div>
                    <div className="user-email">
                      {u.role} ·{' '}
                      {u.gmailConnected ? (
                        <span className="status-ok">connected</span>
                      ) : (
                        <span className="status-warn">not connected</span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      className="btn btn-sm"
                      onClick={() => viewInbox(u)}
                      disabled={!u.gmailConnected || (loadingEmails && isActive)}
                    >
                      {isActive && loadingEmails ? 'Loading...' : 'View'}
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => deleteUser(u)}
                      disabled={deletingId === u.id}
                      style={{
                        background: '#fdecea',
                        color: '#b3261e',
                        border: '1px solid #f5b5b0',
                      }}
                      title="Delete user and their data"
                    >
                      {deletingId === u.id ? '...' : 'Delete'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>

        <main className="admin-emails">
          {!selected && (
            <div className="admin-empty">
              Pick a user on the left and click <strong>View</strong> to see their inbox.
            </div>
          )}

          {selected && (
            <>
              <div className="admin-emails-header">
                <div>
                  <h4>{selected.email}</h4>
                  <p className="admin-hint" style={{ margin: 0 }}>
                    {emails.length} message{emails.length === 1 ? '' : 's'}
                  </p>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => viewInbox(selected)}
                  disabled={loadingEmails}
                >
                  {loadingEmails ? 'Loading...' : 'Refresh'}
                </button>
              </div>

              {error && <div className="error">{error}</div>}

              {loadingEmails && emails.length === 0 && (
                <p className="admin-hint">Loading emails...</p>
              )}

              {!loadingEmails && emails.length === 0 && !error && (
                <div className="admin-empty">No emails in this inbox.</div>
              )}

              <ul className="email-list">
                {emails.map((e) => (
                  <li key={e.id} className="email-item">
                    <div className="email-subject">{e.subject}</div>
                    <div className="email-from">{e.from}</div>
                    <div className="email-date">{e.date}</div>
                    <div className="email-snippet">{e.snippet}...</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </main>
      </div>
    </div>
  );
}