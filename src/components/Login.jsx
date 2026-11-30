import React from 'react';

export default function Login({ onLogin }) {
  return (
    <div className="login-wrap">
      <div className="admin-card admin-login">
        <h2>Sign In</h2>
        <p className="admin-hint">
          Continue with Google, for faster sign in without password
        </p>
        <button className="btn" onClick={onLogin} style={{ width: '100%' }}>
          Continue with Google
        </button>
      </div>
    </div>
  );
}