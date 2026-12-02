import React, { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

function decodeBase64Url(data) {
  if (!data) return '';
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  try {
    return decodeURIComponent(
      atob(b64 + pad)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
  } catch {
    try { return atob(b64 + pad); } catch { return ''; }
  }
}

function extractGmailBody(payload) {
  if (!payload) return { text: '', html: '' };
  if (payload.body?.data) {
    if (payload.mimeType === 'text/html') return { text: '', html: decodeBase64Url(payload.body.data) };
    return { text: decodeBase64Url(payload.body.data), html: '' };
  }
  let text = '';
  let html = '';
  for (const part of payload.parts || []) {
    const sub = extractGmailBody(part);
    if (sub.html && !html) html = sub.html;
    if (sub.text && !text) text = sub.text;
  }
  return { text, html };
}

function extractOutlookBody(message) {
  const contentType = (message.body?.contentType || '').toLowerCase();
  const content = message.body?.content || '';
  if (contentType === 'html') return { text: '', html: content };
  return { text: content, html: '' };
}

function getOutlookHeader(message, name) {
  const k = name.toLowerCase();
  if (k === 'subject') return message.subject || '';
  if (k === 'from') {
    const f = message.from?.emailAddress;
    return f ? `${f.name || ''} <${f.address || ''}>`.trim() : '';
  }
  if (k === 'to') {
    const list = message.toRecipients || [];
    return list
      .map((r) => {
        const a = r.emailAddress;
        return a ? `${a.name || ''} <${a.address || ''}>`.trim() : '';
      })
      .filter(Boolean)
      .join(', ');
  }
  if (k === 'date') return message.receivedDateTime || '';
  return '';
}

function getGmailHeader(message, name) {
  const hs = message.payload?.headers || [];
  return hs.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
}

function extractBody(message, provider) {
  if (provider === 'outlook') return extractOutlookBody(message);
  return extractGmailBody(message.payload);
}

function getHeader(message, provider, name) {
  if (provider === 'outlook') return getOutlookHeader(message, name);
  return getGmailHeader(message, name);
}

function EmailList({ emails, onOpen }) {
  if (!emails.length) return <p className="admin-empty">No emails found.</p>;
  return (
    <ul className="email-list">
      {emails.map((e) => (
        <li key={e.id} className="email-item" onClick={() => onOpen(e.id)} style={{ cursor: 'pointer' }}>
          <div className="email-subject">{e.subject}</div>
          <div className="email-from">{e.from}</div>
          <div className="email-date">{e.date}</div>
          <div className="email-snippet">{e.snippet}...</div>
        </li>
      ))}
    </ul>
  );
}

function EmailModal({ token, messageId, basePath, provider, onClose }) {
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [resolvedProvider, setResolvedProvider] = useState(provider);

  useEffect(() => {
    let cancel = false;
    setMessage(null);
    setError(null);
    fetch(`${API}${basePath}/${messageId}`, { headers: authHeaders(token) })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
        if (cancel) return;
        setMessage(body.message);
        if (body.provider) setResolvedProvider(body.provider);
      })
      .catch((e) => !cancel && setError(e.message));
    return () => { cancel = true; };
  }, [token, basePath, messageId]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#fff', borderRadius: 12, padding: 24, maxWidth: 800,
          width: '90%', maxHeight: '85vh', overflow: 'auto',
        }}
      >
        <button className="btn btn-secondary" onClick={onClose} style={{ float: 'right' }}>
          Close
        </button>
        {error && <div className="error">{error}</div>}
        {!message && !error && <p>Loading...</p>}
        {message && (() => {
          const subject = getHeader(message, resolvedProvider, 'subject') || '(No Subject)';
          const from = getHeader(message, resolvedProvider, 'from');
          const to = getHeader(message, resolvedProvider, 'to');
          const date = getHeader(message, resolvedProvider, 'date');
          const { text, html } = extractBody(message, resolvedProvider);
          return (
            <div>
              <h3 style={{ marginTop: 0 }}>{subject}</h3>
              <p className="admin-hint" style={{ marginBottom: 16 }}>
                {from && (<><strong>From:</strong> {from}<br /></>)}
                {to && (<><strong>To:</strong> {to}<br /></>)}
                {date && (<><strong>Date:</strong> {date}</>)}
              </p>
              <hr />
              {html ? (
                <div style={{ border: '1px solid #eee', borderRadius: 8, overflow: 'hidden' }}>
                  <iframe
                    title="email-body"
                    sandbox=""
                    srcDoc={html}
                    style={{ width: '100%', height: '60vh', border: 'none' }}
                  />
                </div>
              ) : (
                <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>{text || '(empty body)'}</pre>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}

function InboxPanel({ token, basePath, title, provider }) {
  const [emails, setEmails] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [pageToken, setPageToken] = useState(null);
  const [pageTokens, setPageTokens] = useState([]);
  const [openId, setOpenId] = useState(null);

  const load = async ({ query = q, token: pt = null } = {}) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ maxResults: '10' });
      if (query) params.set('q', query);
      if (pt) params.set('pageToken', pt);

      const res = await fetch(`${API}${basePath}?${params.toString()}`, {
        headers: authHeaders(token),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setEmails(body.emails || []);
      setPageToken(body.nextPageToken || null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPageTokens([]);
    setPageToken(null);
    load({ query: '', token: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basePath, token]);

  const submitSearch = (e) => {
    e.preventDefault();
    setPageTokens([]);
    setPageToken(null);
    load({ query: q, token: null });
  };

  const nextPage = () => {
    if (!pageToken) return;
    setPageTokens((prev) => [...prev, pageToken]);
    load({ query: q, token: pageToken });
  };

  const prevPage = () => {
    if (!pageTokens.length) return;
    const stack = [...pageTokens];
    stack.pop();
    const prev = stack[stack.length - 1] || null;
    setPageTokens(stack);
    load({ query: q, token: prev });
  };

  const placeholder =
    provider === 'outlook'
      ? 'Search Outlook (e.g. invoice, from:alice@example.com)'
      : 'Search Gmail (e.g. from:alice subject:invoice after:2026/01/01)';

  return (
    <div>
      <div className="toolbar" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
      </div>

      <form onSubmit={submitSearch} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid #e4e7ec' }}
        />
        <button className="btn" type="submit" disabled={loading}>
          {loading ? 'Searching…' : 'Search'}
        </button>
      </form>

      {error && <div className="error" style={{ marginBottom: 12 }}>{error}</div>}
      <EmailList emails={emails} onOpen={setOpenId} />

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn btn-secondary" onClick={prevPage} disabled={!pageTokens.length || loading}>
          ← Prev
        </button>
        <button className="btn btn-secondary" onClick={nextPage} disabled={!pageToken || loading}>
          Next →
        </button>
      </div>

      {openId && (
        <EmailModal
          token={token}
          messageId={openId}
          basePath={basePath}
          provider={provider}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

function UsersPanel({ token, currentUserId, onSelectUser }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/admin/users`, { headers: authHeaders(token) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setUsers(body.users || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const deleteUser = async (user) => {
    setActionError(null);
    setDeletingId(user.id);
    try {
      const res = await fetch(`${API}/api/admin/users/${user.id}`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
      setConfirmId(null);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div>
      <div className="toolbar" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>Users</h3>
        <button className="btn btn-secondary" onClick={load} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error && <div className="error" style={{ marginBottom: 12 }}>{error}</div>}
      {actionError && <div className="error" style={{ marginBottom: 12 }}>{actionError}</div>}

      {!loading && users.length === 0 && !error && <p className="admin-empty">No users yet.</p>}

      <ul className="email-list">
        {users.map((u) => {
          const isSelf = u.id === currentUserId;
          const isConfirming = confirmId === u.id;
          const isDeleting = deletingId === u.id;

          return (
            <li key={u.id} className="email-item">
              <div className="email-subject">{u.email}</div>
              <div className="email-from">
                Role: {u.role} · Provider: {u.provider || 'none'} ·{' '}
                {u.gmailConnected ? 'Connected' : 'Not connected'}
                {isSelf && ' · (you)'}
              </div>

              <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-secondary"
                  disabled={!u.gmailConnected}
                  onClick={() => onSelectUser(u)}
                >
                  View inbox
                </button>

                {!isSelf && !isConfirming && (
                  <button
                    className="btn btn-secondary"
                    style={{ color: '#b3261e', borderColor: '#f5b5b0' }}
                    disabled={!!deletingId}
                    onClick={() => setConfirmId(u.id)}
                  >
                    Delete
                  </button>
                )}

                {!isSelf && isConfirming && (
                  <>
                    <button
                      className="btn"
                      style={{ background: '#b3261e', borderColor: '#b3261e', color: '#fff' }}
                      disabled={isDeleting}
                      onClick={() => deleteUser(u)}
                    >
                      {isDeleting ? 'Deleting…' : 'Confirm delete'}
                    </button>
                    <button
                      className="btn btn-secondary"
                      disabled={isDeleting}
                      onClick={() => setConfirmId(null)}
                    >
                      Cancel
                    </button>
                  </>
                )}

                {isSelf && (
                  <span className="admin-hint" style={{ fontSize: 12, alignSelf: 'center' }}>
                    You can't delete your own account.
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function Dashboard({ session, onLogout, onRefreshSession }) {
  const [tab, setTab] = useState('inbox'); // 'inbox' | 'users' | 'viewUser'
  const [selectedUser, setSelectedUser] = useState(null);

  const { token, user } = session;
  const ownProvider = user.provider || 'gmail';

  const renderTab = () => {
    if (tab === 'inbox') {
      return (
        <InboxPanel
          token={token}
          basePath="/api/admin/my-emails"
          title={`My Inbox (${ownProvider})`}
          provider={ownProvider}
        />
      );
    }
    if (tab === 'users') {
      return (
        <UsersPanel
          token={token}
          currentUserId={user.id}
          onSelectUser={(u) => {
            setSelectedUser(u);
            setTab('viewUser');
          }}
        />
      );
    }
    if (tab === 'viewUser' && selectedUser) {
      return (
        <div>
          <button className="btn btn-secondary" onClick={() => setTab('users')} style={{ marginBottom: 12 }}>
            ← Back to users
          </button>
          <InboxPanel
            token={token}
            basePath={`/api/admin/users/${selectedUser.id}/emails`}
            title={`Inbox of ${selectedUser.email} (${selectedUser.provider || 'none'})`}
            provider={selectedUser.provider || 'gmail'}
          />
        </div>
      );
    }
    return null;
  };

  return (
    <div className="admin-card" style={{ marginTop: 24 }}>
      <div className="toolbar" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>Admin Dashboard</h2>
          <p className="admin-hint" style={{ margin: 0 }}>
            Signed in as {user.email} · Provider: {ownProvider}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" onClick={onRefreshSession}>Refresh</button>
          <button className="btn btn-secondary" onClick={onLogout}>Log out</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button className="btn" onClick={() => setTab('inbox')} style={{ opacity: tab === 'inbox' ? 1 : 0.6 }}>
          My Inbox
        </button>
        <button className="btn" onClick={() => setTab('users')} style={{ opacity: tab === 'users' || tab === 'viewUser' ? 1 : 0.6 }}>
          Users
        </button>
      </div>

      {renderTab()}
    </div>
  );
}