import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function SosPage() {
  const [alerts, setAlerts] = useState([]);
  const [note, setNote] = useState('');
  const [locationConsent, setLocationConsent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [coords, setCoords] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest('/sos');
      setAlerts(res.alerts);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function captureLocation() {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        setLocationConsent(true);
      },
      (err) => {
        setError(`Location permission denied or unavailable: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function triggerSos(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSending(true);
    try {
      const res = await apiRequest('/sos', {
        method: 'POST',
        body: {
          confirmed,
          note,
          locationConsent,
          latitude: locationConsent ? coords?.latitude ?? null : null,
          longitude: locationConsent ? coords?.longitude ?? null : null,
        },
      });
      setNotice(res.notice);
      setNote('');
      setConfirmed(false);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function cancelSos(id) {
    try {
      await apiRequest(`/sos/${id}/cancel`, { method: 'POST' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h1>Manual SOS &amp; Alert History</h1>
      <div className="alert alert-warning">
        <strong>Safety Notice:</strong> Triggering SOS in this demo logs an alert inside SafeLink for your account and
        internal responder portal. It does <strong>not</strong> contact police, Rescue 1122, or hospitals. In a real
        emergency, call your local verified helpline directly.
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-info">{notice}</div>}

      <div className="card">
        <h2>Trigger Manual SOS</h2>
        <form onSubmit={triggerSos}>
          <div className="form-group">
            <label htmlFor="sos-note">Emergency Note (optional)</label>
            <textarea
              id="sos-note"
              className="textarea"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Briefly describe the situation..."
            />
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={captureLocation}>
              Attach Current GPS Location (with permission)
            </button>
            {coords && (
              <span className="muted">
                Captured: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
              </span>
            )}
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={locationConsent}
              onChange={(e) => setLocationConsent(e.target.checked)}
            />
            <span>I consent to include my coordinates with this SOS alert</span>
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              required
            />
            <span>I confirm I want to log a manual SOS alert in SafeLink</span>
          </label>

          <button type="submit" className="btn btn-danger" disabled={sending || !confirmed}>
            {sending ? 'Logging SOS...' : 'Send Manual SOS Alert'}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Alert History</h2>
        {loading ? (
          <p>Loading SOS history...</p>
        ) : alerts.length === 0 ? (
          <p className="muted">No SOS alerts recorded.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Note</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td>{new Date(a.createdAt).toLocaleString()}</td>
                    <td>{a.note || '—'}</td>
                    <td>
                      {a.latitude !== null ? `${a.latitude.toFixed(4)}, ${a.longitude.toFixed(4)}` : 'Not shared'}
                    </td>
                    <td>
                      <span className={`badge ${a.status === 'active' ? 'badge-danger' : 'badge-neutral'}`}>
                        {a.status}
                      </span>
                    </td>
                    <td>
                      {a.status === 'active' && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => cancelSos(a.id)}>
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
