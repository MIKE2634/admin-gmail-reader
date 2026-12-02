import React, { useEffect, useState } from 'react';
import Nango from '@nangohq/frontend';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}

function OutlookIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#0F6CBD" d="M44 13H22v22h22a2 2 0 0 0 2-2V15a2 2 0 0 0-2-2z"/>
      <path fill="#28A8EA" d="M22 13l-9.5 11L22 35h20a2 2 0 0 0 2-2V15a2 2 0 0 0-2-2H22z"/>
      <path fill="#0F6CBD" d="M4 11h18v26H4z"/>
      <path fill="#FFFFFF" d="M13 30.2c-3.3 0-5.4-2.5-5.4-6.2s2.1-6.2 5.5-6.2c3.3 0 5.4 2.5 5.4 6.2s-2.2 6.2-5.5 6.2zm0-9.9c-1.8 0-2.9 1.5-2.9 3.7s1.1 3.7 2.9 3.7 2.9-1.5 2.9-3.7-1.1-3.7-2.9-3.7z"/>
    </svg>
  );
}

export default function Login({ onLogin }) {
  const [authError, setAuthError] = useState(null);
  const [connecting, setConnecting] = useState(null); // 'gmail' | 'outlook' | null

  useEffect(() => {
    const msg = sessionStorage.getItem('authError');
    if (msg) setAuthError(msg);
  }, []);

  const handleConnect = async (integration) => {
    setConnecting(integration);
    setAuthError(null);

    try {
      const sessionRes = await fetch(`${API}/api/nango/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ integration }),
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
            setConnecting(null);
            return;
          }
          if (event.type !== 'connect') return;

          setConnecting(null);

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
      setConnecting(null);
    }
  };

  return (
    <div className="login-wrap">
      <div className="admin-card admin-login">
        <h2>Sign In</h2>
        <p className="admin-hint">
          Choose your email provider to continue. We use Nango for secure and
          faster account set up, choose your provider below.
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

        <button
          className="btn"
          onClick={() => handleConnect('gmail')}
          disabled={!!connecting}
          style={{
            width: '100%',
            marginTop: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          <GoogleIcon />
          {connecting === 'gmail' ? 'Connecting…' : 'Continue with Google'}
        </button>

        <button
          className="btn btn-secondary"
          onClick={() => handleConnect('outlook')}
          disabled={!!connecting}
          style={{
            width: '100%',
            marginTop: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          <OutlookIcon />
          {connecting === 'outlook' ? 'Connecting…' : 'Continue with Outlook'}
        </button>

        
      </div>
    </div>
  );
}