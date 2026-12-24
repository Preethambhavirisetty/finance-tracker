import PeriodFilter, { filterByPeriod } from '../transactions/PeriodFilter';
import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useOutletContext, useNavigate } from 'react-router-dom';
import { api, APIError } from '../../utils/api';
import './dashboard.css';
import FlowInsights from './FlowInsights';
import AccountDeck from './AccountDeck';
import TransactionForm from './TransactionForm';
import TransactionList from './TransactionList';
import { Activity, ArrowUpRight, Plus } from 'lucide-react';



const Dashboard = () => {
  const { profileId } = useParams();
  const { selectedId, setSelectedId, period, setPeriod } = useOutletContext();
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState([]);
  const [showAddTransaction, setShowAddTransaction] = useState(false);
  const [accounts, setAccounts] = useState(null);
  const [accountError, setAccountError] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState('loading');

  useEffect(() => {
    let active = true;
    async function loadAccounts() {
      try {
        const result = await api.getAccounts(profileId);
        if (active) { setAccounts(result); setAccountError(false); }
      } catch {
        if (active) setAccountError(true);
      }
    }
    loadAccounts();
    return () => { active = false; };
  }, [profileId, transactions]);

  const loadTransactions = useCallback(async (id) => {
    try {
      const data = await api.getTransactions(id);
      setTransactions(data);
      setTransactionStatus('ready');
    } catch (error) {
      setTransactionStatus('error');
      if (error instanceof APIError && error.status !== 401) {
        console.error('Failed to load transactions:', error.message);
      }
    }
  }, []);

  useEffect(() => { loadTransactions(profileId); }, [profileId, loadTransactions]);

  const handleTransactionAdded = (transaction) => {
    setTransactions([transaction, ...transactions]);
    setShowAddTransaction(false);
  };

  const deleteTransaction = async (transactionId) => {
    if (!window.confirm('Are you sure you want to delete this transaction?')) {
      return;
    }
    
    try {
      await api.deleteTransaction(transactionId);
      setTransactions(transactions.filter(t => t.id !== transactionId));
    } catch (error) {
      const message = error instanceof APIError ? error.message : 'Failed to delete transaction';
      alert(message);
    }
  };

  const selectedAccount = accounts?.find(account => account.id === selectedId);
  const [preferredCurrency, setPreferredCurrency] = useState('USD');
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');
  const currencyById = new Map((accounts || []).map(account => [account.id, account.currency || 'USD']));
  const currencies = [...new Set([...currencyById.values(), ...transactions.filter(t => !currencyById.has(t.account_id)).map(() => 'USD')])];
  const currency = selectedAccount?.currency || (currencies.includes(preferredCurrency) ? preferredCurrency : currencies[0]) || 'USD';
  const money = amount => {
    if (amount == null) return 'Unavailable';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount); }
    catch { return `${amount.toFixed(2)} ${currency}`; }
  };
  const visibleTransactions = filterByPeriod(transactions.filter(t => selectedAccount
    ? t.account_id === selectedAccount.id : (currencyById.get(t.account_id) || 'USD') === currency), period);
  const credit = selectedAccount?.type === 'credit_card';
  const balance = selectedAccount ? selectedAccount.balance : (accounts || [])
    .filter(a => (a.currency || 'USD') === currency).reduce((sum,a) => sum + (a.type === 'credit_card' ? -a.balance : a.balance), 0);
  const availableCredit = selectedAccount?.available_credit ?? (selectedAccount?.credit_limit != null && balance != null
    ? Math.max(0, selectedAccount.credit_limit - balance) : null);
  async function refreshBalances() {
    setSyncing(true);
    setSyncError('');
    try {
      await api.syncPlaidAccount(selectedAccount.plaid_item_id);
      await loadTransactions(profileId);
    } catch (error) { setSyncError(error.message); }
    finally { setSyncing(false); }
  }
  const transactionView = { account: selectedAccount && { id: selectedAccount.id, name: selectedAccount.name }, period };
  const openTransactions = () => navigate(`/transactions/${profileId}`, { state: transactionView });

  const available = transactionStatus === 'ready' && accounts !== null && !accountError;

  return (
    <main className="finance-workspace">
      <div className="finance-frame">
        <div className="finance-heading"><h1>Financial overview</h1>
          {!selectedAccount && currencies.length > 1 && <label>Currency <select value={currency} onChange={e => setPreferredCurrency(e.target.value)}>{currencies.map(code => <option key={code}>{code}</option>)}</select></label>}
          <PeriodFilter period={period} onChange={setPeriod} />
        </div>
        {transactionStatus === 'error' && <p role="alert">Transactions could not load. <button onClick={() => loadTransactions(profileId)}>Retry</button></p>}
        <div className="finance-grid">
          <section className="finance-hero">
            <div className="finance-orbit" aria-hidden="true" />
            <div className="finance-hero-content"><span className="finance-label"><Activity size={17}/> {credit ? 'Outstanding balance' : selectedAccount ? 'Current balance' : 'Net account balance'}</span>
              <strong>{accountError || accounts === null ? '—' : money(credit && balance != null ? Math.max(0, balance) : balance)}</strong>
              {credit && <div className="credit-available"><span>Remaining available credit</span><b>{money(availableCredit)}</b></div>}
              {credit && balance < 0 && <small>Credit balance {money(-balance)}</small>}
              <small>{selectedAccount?.plaid_item_id ? 'Latest synced balance' : 'Current balance'} · independent of date filter</small>
              {selectedAccount?.plaid_item_id && <button disabled={syncing} onClick={refreshBalances}>{syncing ? 'Refreshing…' : 'Refresh from bank'}</button>}
              {syncError && <p role="alert">{syncError}</p>}
              <button aria-expanded={showAddTransaction} onClick={() => setShowAddTransaction(!showAddTransaction)}>
                <Plus size={16}/>{showAddTransaction ? 'Close form' : 'Add transaction'}</button>
            </div>
          </section>
          <section className="finance-pane finance-wallet">
            <div className="finance-section"><h2>Accounts</h2><button aria-label="Manage accounts" onClick={() => navigate(`/settings/${profileId}`, {state: {tab: 'accounts'}})}><ArrowUpRight size={18}/></button></div>
            <AccountDeck accounts={accounts} failed={accountError} selectedId={selectedAccount?.id ?? null} onSelect={setSelectedId}
              onManage={() => navigate(`/settings/${profileId}`, {state: {tab: 'accounts'}})} />
          </section>
          {showAddTransaction && <div className="finance-form"><TransactionForm profileId={profileId} onTransactionAdded={handleTransactionAdded} onCancel={() => setShowAddTransaction(false)} /></div>}
          {available && <FlowInsights rows={visibleTransactions} period={period} money={money}/>}
        </div>
        {available && <div className="finance-history"><TransactionList transactions={visibleTransactions} onViewAll={openTransactions} onDelete={deleteTransaction}/></div>}
      </div>
    </main>
  );
};

export default Dashboard;
