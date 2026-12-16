import { useEffect, useState } from 'react';
import { apiRequest, getStoredToken } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function IncidentReportsPage() {
  const { user } = useAuth();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editDesc, setEditDesc] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [form, setForm] = useState({
    type: 'medical',
    description: '',
    locationConsent: false,
    approximateArea: '',
    latitude: null,
    longitude: null,
  });

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest('/incidents');
      setIncidents(res.incidents);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function attachGps() {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation unavailable.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          locationConsent: true,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        }));
      },
      (err) => setError(`Location permission denied: ${err.message}`)
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest('/incidents', {
        method: 'POST',
        body: {
          type: form.type,
          description: form.description,
          locationConsent: form.locationConsent,
          approximateArea: form.locationConsent ? form.approximateArea : null,
          latitude: form.locationConsent ? form.latitude : null,
          longitude: form.locationConsent ? form.longitude : null,
        },
      });

      if (photoFile) {
        const fd = new FormData();
        fd.append('photo', photoFile);
        await apiRequest(`/incidents/${res.incident.id}/attachments`, {
          method: 'POST',
          body: fd,
          isFormData: true,
        });
      }

      setForm({
        type: 'medical',
        description: '',
        locationConsent: false,
        approximateArea: '',
        latitude: null,
        longitude: null,
      });
      setPhotoFile(null);
      setSuccess('Incident report saved in SafeLink (not dispatched to police or rescue).');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleWithdraw(id) {
    setError('');
    try {
      await apiRequest(`/incidents/${id}`, { method: 'DELETE' });
      setSuccess('Incident report withdrawn.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveEdit(id) {
    setError('');
    try {
      await apiRequest(`/incidents/${id}`, {
        method: 'PATCH',
        body: { description: editDesc },
      });
      setEditingId(null);
      setSuccess('Incident updated.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleResponderStatus(id, status) {
    setError('');
    try {
      await apiRequest(`/incidents/${id}`, { method: 'PATCH', body: { status } });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const token = getStoredToken();

  return (
    <div>
      <h1>Emergency Incident Reporting</h1>
      <div className="alert alert-warning">
        Submitting an incident report stores it inside SafeLink for review by authorized role-matched responders.{' '}
        <strong>It is NOT automatically a police, ambulance, or rescue dispatch.</strong>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card">
        <h2>Create Incident Report</h2>
        <form onSubmit={handleSubmit}>
          <div className="grid-cards">
            <div className="form-group">
              <label htmlFor="ir-type">Incident Type</label>
              <select
                id="ir-type"
                className="select"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
              >
                <option value="medical">Medical</option>
                <option value="fire">Fire</option>
                <option value="flood">Flood</option>
                <option value="traffic">Traffic</option>
                <option value="security">Security</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="ir-photo">Optional Photo (JPG/PNG/WEBP, max 5MB)</label>
              <input
                id="ir-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="input"
                onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="ir-desc">Short Description (min 10 chars)</label>
            <textarea
              id="ir-desc"
              className="textarea"
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
              minLength={10}
            />
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.locationConsent}
              onChange={(e) => setForm({ ...form, locationConsent: e.target.checked })}
            />
            <span>I consent to include approximate location details with this report</span>
          </label>

          {form.locationConsent && (
            <div className="row" style={{ marginBottom: 14 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Approximate area / landmark (e.g. G-9 Markaz)"
                value={form.approximateArea}
                onChange={(e) => setForm({ ...form, approximateArea: e.target.value })}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={attachGps}>
                Attach GPS
              </button>
              {form.latitude !== null && (
                <span className="muted">
                  ({form.latitude.toFixed(4)}, {form.longitude.toFixed(4)})
                </span>
              )}
            </div>
          )}

          <button type="submit" className="btn">
            Submit Report
          </button>
        </form>
      </div>

      <div className="card">
        <h2>{user.role === 'responder' ? `Assigned / Role-Matched Incidents (${user.responderRole})` : 'Incident Reports'}</h2>
        {loading ? (
          <p>Loading reports...</p>
        ) : incidents.length === 0 ? (
          <p className="muted">No incident reports available for your account/role.</p>
        ) : (
          incidents.map((inc) => (
            <div key={inc.id} className="card" style={{ marginTop: 12 }}>
              <div className="space-between">
                <div>
                  <span className="badge badge-info">{inc.type}</span>{' '}
                  <span className={`badge ${inc.status === 'withdrawn' ? 'badge-neutral' : 'badge-warning'}`}>
                    {inc.status}
                  </span>{' '}
                  <span className="muted">Role scope: {inc.requiredResponderRole}</span>
                </div>
                <span className="muted">{new Date(inc.createdAt).toLocaleString()}</span>
              </div>

              {editingId === inc.id ? (
                <div style={{ marginTop: 10 }}>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                  />
                  <div className="row" style={{ marginTop: 8 }}>
                    <button type="button" className="btn btn-sm" onClick={() => handleSaveEdit(inc.id)}>
                      Save
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p style={{ marginTop: 10 }}>{inc.description}</p>
              )}

              {inc.approximateArea && (
                <p className="muted" style={{ margin: '4px 0' }}>
                  Area: {inc.approximateArea}
                </p>
              )}

              {inc.attachments.length > 0 && (
                <div className="row" style={{ marginTop: 8 }}>
                  {inc.attachments.map((att) => (
                    <a
                      key={att.id}
                      href={`/api/incidents/${inc.id}/attachments/${att.id}?token=${encodeURIComponent(token)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      View Photo: {att.originalName}
                    </a>
                  ))}
                </div>
              )}

              {inc.auditTrail.length > 0 && (
                <details style={{ marginTop: 10 }}>
                  <summary className="muted" style={{ cursor: 'pointer' }}>
                    Status &amp; Audit Timeline ({inc.auditTrail.length})
                  </summary>
                  <ul>
                    {inc.auditTrail.map((a) => (
                      <li key={a.id} className="muted">
                        {new Date(a.createdAt).toLocaleString()} — {a.action} ({a.actorRole || 'user'})
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="row" style={{ marginTop: 10 }}>
                {inc.ownerId === user.id && inc.status !== 'withdrawn' && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setEditingId(inc.id);
                        setEditDesc(inc.description);
                      }}
                    >
                      Edit
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => handleWithdraw(inc.id)}>
                      Withdraw Report
                    </button>
                  </>
                )}
                {(user.role === 'responder' || user.role === 'admin') && inc.status !== 'withdrawn' && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleResponderStatus(inc.id, 'under_review')}
                    >
                      Mark Under Review
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleResponderStatus(inc.id, 'resolved')}
                    >
                      Mark Resolved
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
