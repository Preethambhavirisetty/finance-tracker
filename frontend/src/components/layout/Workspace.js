import React, { useEffect, useState, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Layers, ChevronDown, User, LogOut } from 'lucide-react';
import { api } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { currentMonth } from '../transactions/PeriodFilter';

export default function Workspace() {
  const { profileId } = useParams();
  return <ProfileWorkspace key={profileId} profileId={profileId}/>;
}

function ProfileWorkspace({ profileId }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const menu = useRef(null);
  const [profile, setProfile] = useState(null);
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [period, setPeriod] = useState(currentMonth);
  useEffect(() => {
    let active = true;
    api.getProfiles().then(profiles => {
      if (!active) return;
      const found = profiles.find(p => String(p.id) === profileId);
      if (found) setProfile(found);
      else navigate('/profiles', { replace: true });
    }).catch(() => { if (active) navigate('/profiles', { replace: true }); });
    return () => { active = false; };
  }, [profileId, navigate]);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!menu.current?.contains(e.target) || e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return <div className="workspace-shell">
    <header className="finance-nav workspace-nav">
      <div className="finance-brand"><span><Layers size={21}/></span>Finance Tracker</div>
      <nav aria-label="Workspace">{[['dashboard','Overview'],['transactions','Transactions'],['settings','Settings']].map(([path,title]) =>
        <NavLink key={path} to={`/${path}/${profileId}`}>{title}</NavLink>)}</nav>
      <div className="finance-profile" ref={menu}>
        <button aria-expanded={open} aria-label="Profile menu" onClick={() => setOpen(!open)}><b>{profile?.name?.slice(0,1) || <User size={16}/>}</b>{profile?.name}<ChevronDown size={14}/></button>
        {open && <div className="finance-menu">
          <button onClick={() => navigate('/profiles')}><User size={16}/>Switch profile</button>
          <button onClick={async () => { await logout(); navigate('/'); }}><LogOut size={16}/>Sign out</button>
        </div>}
      </div>
    </header>
    <Outlet context={{ selectedId, setSelectedId, period, setPeriod }}/>
  </div>;
}
