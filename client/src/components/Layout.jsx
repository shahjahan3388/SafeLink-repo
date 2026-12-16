import { NavLink, Link } from 'react-router-dom';
import { ShieldAlert, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export default function Layout({ children }) {
  const { user, logout, health } = useAuth();

  return (
    <div className="app-shell">
      <div className={`demo-banner ${health.liveIntegrationsVerified ? 'live' : ''}`} role="status">
        {health.demoBanner}
      </div>

      <header className="topbar">
        <Link to="/" className="brand">
          <ShieldAlert size={22} />
          <span>SafeLink Pakistan</span>
        </Link>

        <nav className="nav-links" aria-label="Primary navigation">
          {user ? (
            <>
              <NavLink to="/" end className="nav-link">
                Dashboard
              </NavLink>
              <NavLink to="/sos" className="nav-link">
                SOS
              </NavLink>
              <NavLink to="/contacts" className="nav-link">
                Trusted Contacts
              </NavLink>
              <NavLink to="/location-sharing" className="nav-link">
                Location
              </NavLink>
              <NavLink to="/nearby-help" className="nav-link">
                Nearby Help
              </NavLink>
              <NavLink to="/incidents" className="nav-link">
                Incidents
              </NavLink>
              <NavLink to="/first-aid" className="nav-link">
                First Aid
              </NavLink>
              <NavLink to="/emergency-contacts" className="nav-link">
                Helplines
              </NavLink>
              <NavLink to="/disaster-alerts" className="nav-link">
                Alerts
              </NavLink>
              <NavLink to="/check-ins" className="nav-link">
                Check-Ins
              </NavLink>
              {(user.role === 'responder' || user.role === 'admin') && (
                <NavLink to="/responder" className="nav-link">
                  Responder Portal
                </NavLink>
              )}
              {user.role === 'admin' && (
                <NavLink to="/admin" className="nav-link">
                  Admin
                </NavLink>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={logout}>
                <LogOut size={15} />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <NavLink to="/first-aid" className="nav-link">
                Offline First Aid
              </NavLink>
              <NavLink to="/emergency-contacts" className="nav-link">
                Verified Helplines
              </NavLink>
              <NavLink to="/login" className="nav-link">
                Sign In
              </NavLink>
              <NavLink to="/register" className="nav-link">
                Register
              </NavLink>
            </>
          )}
        </nav>
      </header>

      <main className="main-container">{children}</main>

      <footer className="footer">
        SafeLink Pakistan — Presented by Shahjahan &amp; Muntazir. Demo implementation; official deployment requires security review, provider approvals, and device testing.
      </footer>
    </div>
  );
}
