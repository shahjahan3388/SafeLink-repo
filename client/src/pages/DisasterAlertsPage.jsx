import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

const REGIONS = ['Islamabad', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan', 'Gilgit-Baltistan'];

export default function DisasterAlertsPage() {
  const [data, setData] = useState(null);
  const [selectedRegions, setSelectedRegions] = useState([]);
  const [filterRegion, setFilterRegion] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function load(regionFilter = filterRegion) {
    setLoading(true);
    setError('');
    try {
      const q = regionFilter && regionFilter !== 'all' ? `?region=${encodeURIComponent(regionFilter)}` : '';
      const res = await apiRequest(`/disaster-alerts${q}`);
      setData(res);
      setSelectedRegions(res.subscriptions || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(filterRegion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterRegion]);

  function toggleSub(region) {
    setSelectedRegions((prev) =>
      prev.includes(region) ? prev.filter((r) => r !== region) : [...prev, region]
    );
  }

  async function saveSubscriptions() {
    setError('');
    setSuccess('');
    try {
      await apiRequest('/disaster-alerts/subscriptions', {
        method: 'POST',
        body: { regions: selectedRegions },
      });
      setSuccess('Region subscriptions updated.');
      load(filterRegion);
    } catch (err) {
      setError(err.message);
    }
  }

  async function markAlert(id, dismissed) {
    try {
      await apiRequest(`/disaster-alerts/${id}/read`, {
        method: 'POST',
        body: { dismissed },
      });
      load(filterRegion);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h1>Official Disaster Alerts</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      {data && !data.configured && (
        <div className="alert alert-warning">
          <strong>Live Alerts Unavailable:</strong> {data.unavailableReason} SafeLink does not fabricate disaster
          warnings when no official/authorized feed is connected.
        </div>
      )}

      {data && !data.pushConfigured && (
        <div className="alert alert-info">
          Push notifications require configuring server VAPID keys (<code>VAPID_PUBLIC_KEY</code>,{' '}
          <code>VAPID_PRIVATE_KEY</code>) and explicit user opt-in.
        </div>
      )}

      <div className="card">
        <h2>Region Subscriptions</h2>
        <div className="row">
          {REGIONS.map((r) => (
            <label key={r} className="checkbox-row" style={{ marginRight: 12 }}>
              <input
                type="checkbox"
                checked={selectedRegions.includes(r)}
                onChange={() => toggleSub(r)}
              />
              <span>{r}</span>
            </label>
          ))}
        </div>
        <button type="button" className="btn btn-sm" onClick={saveSubscriptions}>
          Save Subscriptions
        </button>
      </div>

      <div className="card">
        <div className="space-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Active Notices</h2>
          <select
            aria-label="Filter disaster alerts by region"
            className="select"
            style={{ width: 220 }}
            value={filterRegion}
            onChange={(e) => setFilterRegion(e.target.value)}
          >
            <option value="all">All Regions</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <p>Loading disaster alerts...</p>
        ) : !data?.alerts?.length ? (
          <p className="muted">
            {data?.configured
              ? 'No active non-expired alerts matched this filter.'
              : 'No official disaster feed is configured, so live alerts are unavailable.'}
          </p>
        ) : (
          data.alerts
            .filter((a) => !a.dismissed)
            .map((a) => (
              <div key={a.id} className="card" style={{ marginTop: 10 }}>
                <div className="space-between">
                  <div>
                    <span className={`badge ${a.severity === 'critical' ? 'badge-danger' : 'badge-warning'}`}>
                      {a.severity}
                    </span>{' '}
                    <span className="badge badge-info">{a.alertType}</span>{' '}
                    <strong>{a.region}</strong>
                  </div>
                  <span className="muted">
                    {a.readAt ? 'Read' : 'Unread'}
                  </span>
                </div>
                <h3 style={{ margin: '8px 0 4px' }}>{a.title}</h3>
                <p>{a.message}</p>
                <p className="muted">
                  Source: <strong>{a.source}</strong> | Issued: {new Date(a.issuedAt).toLocaleString()} | Expires:{' '}
                  {new Date(a.expiresAt).toLocaleString()}
                </p>
                <div className="row">
                  {!a.readAt && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => markAlert(a.id, false)}>
                      Mark as Read
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => markAlert(a.id, true)}>
                    Dismiss
                  </button>
                </div>
              </div>
            ))
        )}
      </div>
    </div>
  );
}
