import React, { useEffect, useState } from 'react';
import Nango from '@nangohq/frontend';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function Login({ onLogin }) {
  const [authError, setAuthError] = useState(null);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    const msg = sessionStorage.getItem('authError');
    if (msg) setAuthError(msg);
  }, []);

  const handleConnectGmail = async () => {
    setConnecting(true);
    setAuthError(null);

    try {
      const sessionRes = await fetch(`${API}/api/nango/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const sessionBody = await sessionRes.json();
      if (!sessionRes.ok) {
        throw new Error(sessionBody.error || `HTTP ${sessionRes.status}`);
      }

      const { sessionToken: nangoSessionToken, endUserId } = sessionBody;

      const nango = new Nango();
      nango.openConnectUI({
        sessionToken: nangoSessionToken,
        onEvent: async (event) => {
          if (event.type === 'close') {
            setConnecting(false);
            return;
          }
          if (event.type !== 'connect') return;

          setConnecting(false);

          // CHANGED: pass BOTH connectionId (if present) and endUserId.
          // The parent calls /api/auth/claim with whichever it has.
          try {
            await onLogin({
              connectionId: event.connectionId || null,
              endUserId: endUserId || null,
            });
          } catch (err) {
            setAuthError(err.message);
          }
        },
      });
    } catch (err) {
      setAuthError(err.message);
      setConnecting(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="admin-card admin-login">
        <h2>Sign In</h2>
        <p className="admin-hint">
          Continue with Google — the fastest, password-free way to get started.
          We use Nango for quick and secure Google account verification.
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
          The last confirmation, Google will ask for permission for Google
          itself to read your emails. You <strong>must leave the checkbox
          ticked</strong> — This allows us to make sure we send the details in
          the right and secure email.
        </div>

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

        <button
          className="btn"
          onClick={handleConnectGmail}
          disabled={connecting}
          style={{ width: '100%' }}
        >
          {connecting ? 'Connecting…' : 'Continue with Google'}
        </button>
      </div>
    </div>
  );
}