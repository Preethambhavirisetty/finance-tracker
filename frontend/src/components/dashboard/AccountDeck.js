import React from 'react';
import { Wallet, ChevronDown } from 'lucide-react';

function formatBalance(account) {
  const currency = account.currency || 'USD';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(account.balance);
  } catch {
    return `${account.balance} ${currency}`;
  }
}

export default function AccountDeck({ accounts, failed, selectedId, onSelect, onManage }) {
  if (failed) return <p role="status">Accounts unavailable.</p>;
  if (!accounts) return <p role="status">Loading accounts…</p>;
  if (!accounts.length) return <button className="deck-empty" onClick={onManage}><Wallet size={22}/> Add or connect an account</button>;

  return <div className="account-deck" aria-label="Accounts">
    <button className="deck-reset" aria-pressed={selectedId === null} onClick={() => onSelect(null)}>All accounts</button>
    {accounts.map(account => {
      const expanded = account.id === selectedId;
      return <button type="button" className="account-sheet" key={account.id}
        aria-expanded={expanded} aria-pressed={expanded} onClick={() => onSelect(account.id)}>
        <span className="sheet-title"><Wallet size={18}/><strong>{account.name}</strong><ChevronDown size={16}/></span>
        {expanded && <span className="sheet-details">
          <span>{(account.type || 'Account').replace(/_/g, ' ')} balance</span>
          <strong>{formatBalance(account)}</strong>
        </span>}
      </button>;
    })}
  </div>;
}
