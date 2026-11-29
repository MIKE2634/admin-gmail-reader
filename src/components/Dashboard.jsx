import React from 'react';
import Inbox from './Inbox';
import AdminPanel from './AdminPanel';

export default function Dashboard({ session, onLogout }) {
  const { token, user } = session;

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

      <Inbox token={token} />

      {user.role === 'admin' && <AdminPanel token={token} />}
    </div>
  );
}