import React, { useEffect, useState } from 'react';

export default function Login({ onLogin }) {
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    const msg = sessionStorage.getItem('authError');
    if (msg) setAuthError(msg);
  }, []);

  return (
    <div className="login-wrap">
      <div className="admin-card admin-login">
        <h2>Sign In</h2>
        <p className="admin-hint">
          Continue with Google — the fastest, password-free way to get started. We use Unipile for quick and secure Google account verification.
        </p>

        {authError && (
          <div
            style={{
              background: '#fdecea',
              border: '1px solid #f5b5b0',
              borderRadius: 10,
              padding: '12px 14px',
              margin: '16px 0',
              fontSize: 14,
              lineHeight: 1.5,
              color: '#b3261e',
            }}
          >
            <strong style={{ display: 'block', marginBottom: 4 }}>
              Email access is required
            </strong>
            {authError}
          </div>
        )}

        <div
          style={{
            background: '#fff8e6',
            border: '1px solid #f5d47a',
            borderRadius: 10,
            padding: '14px 16px',
            margin: '16px 0',
            fontSize: 14,
            lineHeight: 1.6,
            color: '#5c4400',
          }}
        >
          <strong style={{ display: 'block', marginBottom: 6 }}>
            ⚠️ One important step on the next screen
          </strong>
          The last confirmation, Google will ask for permission for google itself to read your emails. You <strong>must
          leave the checkbox ticked</strong> — This allows us to make sure we send the details in the right and secure email.
        </div>

        {/* Mock of Google's consent checkbox */}
        <div
          style={{
            border: '1px solid #e4e7ec',
            borderRadius: 10,
            padding: '14px 16px',
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            background: '#fafbfc',
          }}
        >
          <div
            style={{
              width: 20,
              height: 20,
              borderRadius: 4,
              background: '#1a73e8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
            aria-hidden="true"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2 6.5L4.5 9L10 3.5"
                stroke="#fff"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        <button className="btn" onClick={onLogin} style={{ width: '100%' }}>
          Continue with Google
        </button>
      </div>
    </div>
  );
}