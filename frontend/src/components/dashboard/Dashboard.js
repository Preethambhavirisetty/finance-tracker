import PeriodFilter, { allDates, filterByPeriod } from '../transactions/PeriodFilter';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { User, LogOut, ChevronDown } from 'lucide-react';
import { api, APIError } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import './dashboard.css';
import AccountDeck from './AccountDeck';
import TransactionForm from './TransactionForm';
import TransactionList from './TransactionList';
import { Activity, ArrowDownLeft, ArrowUpRight, Layers, Plus } from 'lucide-react';

const money = value => value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const Dashboard = () => {
  const { profileId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { logout } = useAuth();

  const [currentProfile, setCurrentProfile] = useState(location.state?.profile || null);
  const [transactions, setTransactions] = useState([]);
  const [showAddTransaction, setShowAddTransaction] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef(null);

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

  const loadProfile = useCallback(async (id) => {
    try {
      const profiles = await api.getProfiles();
      const profile = profiles.find(p => p.id === parseInt(id));
      if (profile) {
        setCurrentProfile(profile);
      } else {
        navigate('/profiles');
      }
    } catch (error) {
      console.error('Failed to load profile:', error);
      navigate('/profiles');
    }
  }, [navigate]);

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

  useEffect(() => {
    if (profileId) {
      loadTransactions(profileId);
      
      // If profile not in state, fetch it
      if (!currentProfile) {
        loadProfile(profileId);
      }
    }
  }, [profileId, currentProfile, loadProfile, loadTransactions]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
    };

    if (showDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showDropdown]);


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

  const [period, setPeriod] = useState(allDates);
  const [selectedId, setSelectedId] = useState(null);
  const selectedAccount = accounts?.find(account => account.id === selectedId);
  const accountTransactions = selectedAccount
    ? transactions.filter(transaction => transaction.account_id === selectedAccount.id)
    : transactions;
  const visibleTransactions = filterByPeriod(accountTransactions, period);
  const transactionView = { account: selectedAccount && { id: selectedAccount.id, name: selectedAccount.name }, period };
  const openTransactions = () => navigate(`/transactions/${profileId}`, { state: transactionView });

  const calculateStats = () => {
    const income = visibleTransactions
      .filter(t => t.type === 'income')
      .reduce((sum, t) => sum + parseFloat(t.amount), 0);
    const expenses = visibleTransactions
      .filter(t => t.type === 'expense')
      .reduce((sum, t) => sum + parseFloat(t.amount), 0);
    return { income, expenses, balance: income - expenses };
  };

  const getCategoryBreakdown = () => {
    const breakdown = {};
    visibleTransactions.forEach(t => {
      if (!breakdown[t.category]) {
        breakdown[t.category] = { income: 0, expense: 0 };
      }
      breakdown[t.category][t.type] += parseFloat(t.amount);
    });
    return breakdown;
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const stats = calculateStats();
  const categoryBreakdown = getCategoryBreakdown();
  
  const spending = Object.entries(categoryBreakdown).filter(([, totals]) => totals.expense > 0)
    .sort((a, b) => b[1].expense - a[1].expense);
  const available = transactionStatus === 'ready';
  const displayAmount = value => available ? money(value) : '—';

  return (
    <main className="finance-workspace">
      <div className="finance-frame">
        <header className="finance-nav">
          <div className="finance-brand"><span><Layers size={21} /></span>Finance Tracker</div>
          <nav aria-label="Workspace">
            <span aria-current="page">Overview</span>
            <button onClick={openTransactions}>Transactions</button>
            <button onClick={() => navigate(`/settings/${profileId}`)}>Settings</button>
          </nav>
          <div className="finance-profile" ref={dropdownRef}>
            <button aria-expanded={showDropdown} aria-label="Profile menu" onClick={() => setShowDropdown(!showDropdown)}>
              <b>{currentProfile?.name?.slice(0, 1) || <User size={16} />}</b>
              {currentProfile?.name}<ChevronDown size={14} />
            </button>
            {showDropdown && <div className="finance-menu">
              <button onClick={() => navigate('/profiles')}><User size={16} />Switch profile</button>
              <button onClick={handleLogout}><LogOut size={16} />Sign out</button>
            </div>}
          </div>
        </header>
        <div className="finance-heading"><h1>Financial overview</h1>
          <PeriodFilter period={period} onChange={setPeriod} />
        </div>
        {transactionStatus === 'error' && <p role="alert">Transactions could not load. <button onClick={() => loadTransactions(profileId)}>Retry</button></p>}
        <div className="finance-grid">
          <section className="finance-hero">
            <div className="finance-orbit" aria-hidden="true" />
            <div className="finance-hero-content"><span className="finance-label"><Activity size={17}/> Net cash flow</span>
              <strong>{displayAmount(stats.balance)}</strong>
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
          <section className="finance-pane"><div className="finance-section"><h2>Money movement</h2><Activity size={18}/></div>
            {[['Income',stats.income,ArrowDownLeft],['Expenses',stats.expenses,ArrowUpRight]].map(([label,amount,Icon]) =>
              <div className="finance-metric" key={label}><span><Icon size={16}/>{label}</span><strong>{displayAmount(amount)}</strong>
                <div className="finance-track"><i style={{width: `${100 * amount / (Math.max(stats.income,stats.expenses) || 1)}%`}}/></div></div>)}
          </section>
          <section className="finance-pane"><div className="finance-section"><h2>Spending by category</h2></div>
            {available && !spending.length && <p className="finance-empty">No expenses in this period.</p>}
            <div className="finance-categories">{spending.map(([name, totals]) =>
              <div className="finance-metric" key={name}><span>{name}</span><strong>{money(totals.expense)}</strong><div className="finance-track"><i style={{width: `${100 * totals.expense / stats.expenses}%`}}/></div></div>)}</div>
          </section>
        </div>
        {available && <div className="finance-history"><TransactionList transactions={visibleTransactions} onViewAll={openTransactions} onDelete={deleteTransaction}/></div>}
      </div>
    </main>
  );
};

export default Dashboard;
