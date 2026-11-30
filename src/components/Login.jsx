import React from 'react';

export default function Login({ onLogin }) {
  return (
    <div className="login-wrap">
      <div className="admin-card admin-login">
        <h2>Sign In</h2>
        <p className="admin-hint">
          Continue with Google — the fastest, password-free way to get started.
        </p>
        <p className="admin-hint" style={{ color: '#1a73e8', fontWeight: 500 }}>
          If Google shows a security warning, that's expected. Just click
          <strong> Advanced</strong> → <strong>Continue</strong> — it's the
          quickest path to finish account set up with us.
        </p>
        <button className="btn" onClick={onLogin} style={{ width: '100%' }}>
          Continue with Google
        </button>
      </div>
    </div>
  );
}