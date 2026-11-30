import React from 'react';
import Inbox from './Inbox';
import AdminPanel from './AdminPanel';

export default function Dashboard({ session, onLogout }) {
  const { token, user } = session;
  const isAdmin = user.role === 'admin';

  return (
    <div>
      <div className="dashboard-header">
        <div>
          <h2>{user.email}</h2>
          <p className="admin-hint">
            Role: <strong>{user.role}</strong>
            {user.gmailConnected ? ' · Gmail connected' : ' · Gmail not connected'}
          </p>
        </div>
        <button className="btn btn-secondary" onClick={onLogout}>Log out</button>
      </div>

      {isAdmin && <Inbox token={token} />}
      {isAdmin && <AdminPanel token={token} />}

      {!isAdmin && (
        <div className="admin-card" style={{ marginTop: 24, textAlign: 'center', padding: '48px 24px' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>📧</div>
          <h3 style={{ marginBottom: 8 }}>You're all set</h3>
          <p className="admin-hint" style={{ maxWidth: 420, margin: '0 auto', fontSize: 15, lineHeight: 1.6 }}>
            An email will be sent to <strong>{user.email}</strong> shortly.
            You can safely close this tab.
          </p>
        </div>
      )}
    </div>
  );
}