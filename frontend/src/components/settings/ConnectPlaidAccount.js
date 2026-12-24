import React, { useEffect, useState } from 'react';
import { Landmark } from 'lucide-react';
import { api } from '../../utils/api';

export default function ConnectPlaidAccount({ profileId, onConnected }) {
  const [token, setToken] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) return;
    let active = true;
    let handler;
    let script;

    function finish(text) {
      if (!active) return;
      setMessage(text);
      setToken(null);
      setBusy(false);
    }

    function openLink() {
      if (!active) return;
      try {
        handler = window.Plaid.create({
          token,
          onSuccess: async (publicToken, metadata) => {
            try {
              await api.connectPlaidAccount(profileId, publicToken, metadata.institution);
              if (active) await onConnected();
              finish('Bank connected.');
            } catch (error) {
              finish(error.message);
            }
          },
          onExit: (error) => finish(error ? error.display_message || 'Bank connection failed. Try again.' : ''),
        });
        handler.open();
      } catch {
        finish('Could not open Plaid. Please try again.');
      }
    }

    if (window.Plaid) {
      openLink();
    } else {
      script = document.createElement('script');
      script.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
      script.onload = openLink;
      script.onerror = () => finish('Could not load Plaid. Check your connection and try again.');
      document.head.appendChild(script);
    }
    return () => {
      active = false;
      handler?.destroy();
      script?.remove();
    };
  }, [token, profileId, onConnected]);

  async function connect() {
    setBusy(true);
    setMessage('');
    try {
      const result = await api.createPlaidLinkToken();
      setToken(result.link_token);
    } catch (error) {
      setMessage(error.message);
      setBusy(false);
    }
  }

  return (
    <div className="mb-4">
      <button type="button" disabled={busy} onClick={connect}
        className="inline-flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2 font-semibold text-white hover:bg-gray-700 disabled:opacity-60">
        <Landmark size={18} aria-hidden="true" />
        {busy ? 'Connecting…' : 'Connect bank with Plaid'}
      </button>
      <p role="status" className="mt-2 text-sm text-gray-700">{message}</p>
    </div>
  );
}
