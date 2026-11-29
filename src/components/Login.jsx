import React from 'react';

export default function Login({ onLogin }) {
  return (
    <div className="login-wrap">
      <div className="admin-card admin-login">
        <h2>Sign In</h2>
        <p className="admin-hint">
          Continue with Google. This also grants read-only Gmail access so your inbox appears in the app.
        </p>
        <button className="btn" onClick={onLogin} style={{ width: '100%' }}>
          Continue with Google
        </button>
      </div>
    </div>
  );
}