import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  Hospital,
  FileWarning,
  HeartPulse,
  PhoneCall,
  CloudLightning,
  Clock,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/dashboard')
      .then((res) => setData(res))
      .catch((err) => setError(err.message));
  }, []);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="card">Loading safety dashboard...</div>;

  const cards = [
    {
      to: '/location-sharing',
      title: 'Location Sharing',
      icon: <MapPin size={18} />,
      status: data.cards.locationSharing.statusLabel,
      badgeClass: data.cards.locationSharing.activeCount > 0 ? 'badge-success' : 'badge-neutral',
      desc: 'Consent-based live location sharing with automatic expiry.',
    },
    {
      to: '/nearby-help',
      title: 'Nearby Help',
      icon: <Hospital size={18} />,
      status: `${data.cards.nearbyHelp.provider} — ${data.cards.nearbyHelp.statusLabel}`,
      badgeClass: 'badge-info',
      desc: 'Search hospitals, clinics, and pharmacies with manual area fallback.',
    },
    {
      to: '/incidents',
      title: 'My Reports',
      icon: <FileWarning size={18} />,
      status: data.cards.myReports.statusLabel,
      badgeClass: data.cards.myReports.count > 0 ? 'badge-warning' : 'badge-neutral',
      desc: 'Create, edit, or withdraw emergency incident reports with photo upload.',
    },
    {
      to: '/first-aid',
      title: 'First Aid Offline Status',
      icon: <HeartPulse size={18} />,
      status: data.cards.firstAid.statusLabel,
      badgeClass: 'badge-success',
      desc: 'Medically reviewed first-aid steps cached for offline use.',
    },
    {
      to: '/emergency-contacts',
      title: 'Emergency Contacts',
      icon: <PhoneCall size={18} />,
      status: data.cards.emergencyContacts.statusLabel,
      badgeClass: 'badge-info',
      desc: 'Region-verified official helpline numbers with direct phone dialer link.',
    },
    {
      to: '/disaster-alerts',
      title: 'Disaster Alerts',
      icon: <CloudLightning size={18} />,
      status: data.cards.disasterAlerts.statusLabel,
      badgeClass: data.cards.disasterAlerts.configured ? 'badge-warning' : 'badge-neutral',
      desc: 'Official flood, earthquake, and severe-weather notices by region.',
    },
    {
      to: '/check-ins',
      title: 'Next Safety Check-In',
      icon: <Clock size={18} />,
      status: data.cards.safetyCheckIn.statusLabel,
      badgeClass: data.cards.safetyCheckIn.nextDueAt ? 'badge-info' : 'badge-neutral',
      desc: 'Recurring check-in schedules with grace period and consented alerts.',
    },
  ];

  return (
    <div>
      <div className="card space-between">
        <div>
          <h1 style={{ margin: '0 0 4px' }}>Welcome, {user.name}</h1>
          <p className="muted" style={{ margin: 0 }}>
            Region: <strong>{user.region}</strong> | Role: <strong>{user.role}</strong>
          </p>
        </div>
        <div className="row">
          <Link to="/sos" className="btn btn-danger">
            <ShieldAlert size={18} />
            Manual SOS ({data.core.activeSosCount} active)
          </Link>
          <Link to="/contacts" className="btn btn-secondary">
            <Users size={18} />
            Trusted Contacts ({data.core.trustedContactsCount})
          </Link>
        </div>
      </div>

      <h2 style={{ marginBottom: 12 }}>Safety Features</h2>
      <div className="grid-cards">
        {cards.map((c) => (
          <Link key={c.to} to={c.to} className="feature-card">
            <div>
              <h3>
                {c.icon}
                {c.title}
              </h3>
              <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>
                {c.desc}
              </p>
            </div>
            <div className="space-between">
              <span className={`badge ${c.badgeClass}`}>{c.status}</span>
              <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>Open →</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
