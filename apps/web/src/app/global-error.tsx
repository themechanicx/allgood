'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled global error:', error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0b141a',
          color: '#e9edef',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          padding: '24px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            border: '1px solid #233138',
            backgroundColor: '#111b21',
            borderRadius: '16px',
            padding: '24px',
            textAlign: 'center',
          }}
        >
          <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>
            allgood? encountered an error
          </h1>
          <p style={{ fontSize: '14px', color: '#8696a0', marginTop: '10px', lineHeight: 1.5 }}>
            Please reload the app to recover. Your chats and data are safely stored.
          </p>
          {error.digest ? (
            <p
              style={{
                fontSize: '11px',
                color: '#8696a0',
                fontFamily: 'monospace',
                marginTop: '12px',
              }}
            >
              Ref: {error.digest}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => reset()}
            style={{
              marginTop: '20px',
              height: '40px',
              padding: '0 20px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: '#00a884',
              color: '#0b141a',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Reload allgood?
          </button>
        </div>
      </body>
    </html>
  );
}
