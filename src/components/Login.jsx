import React, { useEffect, useState } from 'react';
import Nango from '@nangohq/frontend';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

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
          Choose your email provider to continue. We use Nango for secure
          OAuth — no passwords ever reach our servers.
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
          style={{ width: '100%', marginTop: 16 }}
        >
          {connecting === 'gmail' ? 'Connecting…' : 'Continue with Google'}
        </button>

        <button
          className="btn btn-secondary"
          onClick={() => handleConnect('outlook')}
          disabled={!!connecting}
          style={{ width: '100%', marginTop: 10 }}
        >
          {connecting === 'outlook' ? 'Connecting…' : 'Continue with Outlook'}
        </button>

        <p className="admin-hint" style={{ marginTop: 16, fontSize: 12, textAlign: 'center' }}>
          We only read your inbox. We never send email on your behalf.
        </p>
      </div>
    </div>
  );
}