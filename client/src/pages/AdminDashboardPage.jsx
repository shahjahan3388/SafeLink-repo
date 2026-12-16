import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function AdminDashboardPage() {
  const [overview, setOverview] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [newContact, setNewContact] = useState({
    region: 'Islamabad',
    label: '',
    phoneNumber: '',
    sourceName: '',
    sourceUrl: 'https://',
    verified: false,
  });

  async function loadAll() {
    setError('');
    try {
      const [ov, ec] = await Promise.all([
        apiRequest('/admin/overview'),
        apiRequest('/admin/emergency-contacts'),
      ]);
      setOverview(ov);
      setContacts(ec.contacts);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function createEmergencyContact(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiRequest('/admin/emergency-contacts', { method: 'POST', body: newContact });
      setNewContact({
        region: 'Islamabad',
        label: '',
        phoneNumber: '',
        sourceName: '',
        sourceUrl: 'https://',
        verified: false,
      });
      setSuccess('Emergency contact directory entry created and logged.');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleVerify(c) {
    try {
      await apiRequest(`/admin/emergency-contacts/${c.id}`, {
        method: 'PATCH',
        body: { verified: !c.verified, clearReport: true },
      });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteContact(id) {
    try {
      await apiRequest(`/admin/emergency-contacts/${id}`, { method: 'DELETE' });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function syncAlerts() {
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest('/admin/disaster-alerts/sync', { method: 'POST' });
      setSuccess(`Synced ${res.syncedCount} active alert(s) from configured official feed.`);
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !overview) return <div className="alert alert-error">{error}</div>;
  if (!overview) return <div className="card">Loading admin dashboard...</div>;

  return (
    <div>
      <h1>Administrator Dashboard</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="grid-cards">
        <div className="card">
          <strong>Users:</strong> {overview.stats.users} (Responders: {overview.stats.responders})
        </div>
        <div className="card">
          <strong>Active SOS:</strong> {overview.stats.activeSos} | <strong>Incidents:</strong> {overview.stats.incidents}
        </div>
        <div className="card">
          <strong>Verified Helplines:</strong> {overview.stats.verifiedEmergencyContacts} |{' '}
          <strong>Flagged:</strong> {overview.stats.reportedIncorrectContacts}
        </div>
        <div className="card">
          <strong>Active Location Shares:</strong> {overview.stats.activeLocationShares}
        </div>
      </div>

      <div className="card">
        <div className="space-between">
          <div>
            <h2 style={{ margin: '0 0 6px' }}>Configured Integrations Status</h2>
            <p className="muted" style={{ margin: 0 }}>
              Email/SMTP: <strong>{overview.integrations.emailConfigured ? 'Configured' : 'Not Configured'}</strong> |
              Disaster Feed: <strong>{overview.integrations.disasterFeedConfigured ? 'Configured' : 'Not Configured'}</strong> |
              Places Provider: <strong>{overview.integrations.placesProvider}</strong> |
              SMS: <strong>{overview.integrations.smsConfigured ? 'Configured' : 'Not Configured'}</strong>
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={syncAlerts}>
            Sync Official Disaster Feed
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Emergency Contacts Directory (Admin Review)</h2>
        <form onSubmit={createEmergencyContact} style={{ marginBottom: 16 }}>
          <div className="grid-cards">
            <input
              className="input"
              placeholder="Region (e.g. Punjab)"
              value={newContact.region}
              onChange={(e) => setNewContact({ ...newContact, region: e.target.value })}
              required
            />
            <input
              className="input"
              placeholder="Service Label"
              value={newContact.label}
              onChange={(e) => setNewContact({ ...newContact, label: e.target.value })}
              required
            />
            <input
              className="input"
              placeholder="Phone Number"
              value={newContact.phoneNumber}
              onChange={(e) => setNewContact({ ...newContact, phoneNumber: e.target.value })}
              required
            />
            <input
              className="input"
              placeholder="Official Source Name"
              value={newContact.sourceName}
              onChange={(e) => setNewContact({ ...newContact, sourceName: e.target.value })}
              required
            />
            <input
              className="input"
              placeholder="Official Source URL"
              value={newContact.sourceUrl}
              onChange={(e) => setNewContact({ ...newContact, sourceUrl: e.target.value })}
              required
            />
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={newContact.verified}
              onChange={(e) => setNewContact({ ...newContact, verified: e.target.checked })}
            />
            <span>Mark as verified against official source</span>
          </label>
          <button type="submit" className="btn btn-sm">
            Add Emergency Contact
          </button>
        </form>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Region</th>
                <th>Label</th>
                <th>Number</th>
                <th>Source</th>
                <th>Verified</th>
                <th>Reported</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id}>
                  <td>{c.region}</td>
                  <td>{c.label}</td>
                  <td>{c.phoneNumber}</td>
                  <td>{c.sourceName}</td>
                  <td>
                    <span className={`badge ${c.verified ? 'badge-success' : 'badge-neutral'}`}>
                      {c.verified ? 'Verified' : 'Unverified'}
                    </span>
                  </td>
                  <td>{c.reportedIncorrect ? `Yes: ${c.reportNote}` : 'No'}</td>
                  <td className="row">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleVerify(c)}>
                      {c.verified ? 'Unverify' : 'Verify'}
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => deleteContact(c.id)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Recent Security &amp; Access Audit Log</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Role</th>
                <th>Action</th>
                <th>Entity</th>
              </tr>
            </thead>
            <tbody>
              {overview.auditLogs.map((l) => (
                <tr key={l.id}>
                  <td>{new Date(l.createdAt).toLocaleString()}</td>
                  <td>{l.actorEmail}</td>
                  <td>{l.actorRole || '—'}</td>
                  <td>{l.action}</td>
                  <td>{l.entityType}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
