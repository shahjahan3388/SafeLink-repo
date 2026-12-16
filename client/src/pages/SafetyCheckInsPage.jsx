import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function SafetyCheckInsPage() {
  const [contacts, setContacts] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [providerStatus, setProviderStatus] = useState({ emailConfigured: false, smsConfigured: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    label: '',
    frequency: 'every_4_hours',
    gracePeriodMinutes: 15,
    selectedContactIds: [],
    consent: false,
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [cRes, ciRes] = await Promise.all([apiRequest('/contacts'), apiRequest('/check-ins/schedules')]);
      setContacts(cRes.contacts);
      setSchedules(ciRes.schedules);
      setTimeline(ciRes.timeline);
      setProviderStatus(ciRes.providerStatus);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function toggleContact(id) {
    setForm((prev) => ({
      ...prev,
      selectedContactIds: prev.selectedContactIds.includes(id)
        ? prev.selectedContactIds.filter((x) => x !== id)
        : [...prev.selectedContactIds, id],
    }));
  }

  async function createSchedule(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiRequest('/check-ins/schedules', {
        method: 'POST',
        body: {
          label: form.label,
          frequency: form.frequency,
          gracePeriodMinutes: Number(form.gracePeriodMinutes),
          selectedContactIds: form.selectedContactIds,
          consent: form.consent,
        },
      });
      setForm({ label: '', frequency: 'every_4_hours', gracePeriodMinutes: 15, selectedContactIds: [], consent: false });
      setSuccess('Safety check-in schedule created.');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function markSafe(scheduleId) {
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest(`/check-ins/${scheduleId}/complete`, { method: 'POST' });
      setSuccess(res.message);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteSchedule(id) {
    try {
      await apiRequest(`/check-ins/schedules/${id}`, { method: 'DELETE' });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function retryNotification(eventId) {
    setError('');
    try {
      await apiRequest(`/check-ins/events/${eventId}/retry-notification`, { method: 'POST' });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h1>Scheduled Safety Check-Ins</h1>
      <div className="alert alert-info">
        Deadlines and grace periods are processed by the server-side scheduler—not browser timers.
        {!providerStatus.emailConfigured && !providerStatus.smsConfigured && (
          <>
            {' '}
            <strong>Note:</strong> Neither SMTP email nor SMS provider is currently configured; missed check-in
            notifications will honestly show <code>failed</code> until configured.
          </>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card">
        <h2>Create Check-In Schedule</h2>
        <form onSubmit={createSchedule}>
          <div className="grid-cards">
            <div className="form-group">
              <label htmlFor="ci-label">Schedule Label</label>
              <input
                id="ci-label"
                className="input"
                placeholder="e.g. Evening Commute Home"
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="ci-freq">Frequency</label>
              <select
                id="ci-freq"
                className="select"
                value={form.frequency}
                onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              >
                <option value="hourly">Every 1 Hour</option>
                <option value="every_4_hours">Every 4 Hours</option>
                <option value="every_12_hours">Every 12 Hours</option>
                <option value="daily">Daily</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="ci-grace">Grace Period (minutes)</label>
              <input
                id="ci-grace"
                type="number"
                min={1}
                max={240}
                className="input"
                value={form.gracePeriodMinutes}
                onChange={(e) => setForm({ ...form, gracePeriodMinutes: e.target.value })}
              />
            </div>
          </div>

          <div className="form-group">
            <label>Notify These Trusted Contacts If Missed</label>
            {contacts.length === 0 ? (
              <p className="muted">No trusted contacts added yet.</p>
            ) : (
              <div className="row">
                {contacts.map((c) => (
                  <label key={c.id} className="checkbox-row" style={{ marginRight: 14 }}>
                    <input
                      type="checkbox"
                      checked={form.selectedContactIds.includes(c.id)}
                      onChange={() => toggleContact(c.id)}
                    />
                    <span>{c.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.consent}
              onChange={(e) => setForm({ ...form, consent: e.target.checked })}
            />
            <span>I consent to notify my selected trusted contacts if I miss a deadline after the grace period</span>
          </label>

          <button type="submit" className="btn">
            Save Check-In Schedule
          </button>
        </form>
      </div>

      <div className="card">
        <div className="space-between">
          <h2>Active Schedules</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
            Refresh Status
          </button>
        </div>

        {loading ? (
          <p>Loading schedules...</p>
        ) : schedules.length === 0 ? (
          <p className="muted">No check-in schedules configured.</p>
        ) : (
          schedules.map((s) => {
            const latestOpen = s.events.find((ev) => ['pending', 'grace_period'].includes(ev.status));
            return (
              <div key={s.id} className="card" style={{ marginTop: 12 }}>
                <div className="space-between">
                  <div>
                    <strong>{s.label}</strong>{' '}
                    {latestOpen?.status === 'grace_period' && (
                      <span className="badge badge-warning">In Grace Period — Check In Now!</span>
                    )}
                  </div>
                  <div className="row">
                    <button type="button" className="btn btn-sm" onClick={() => markSafe(s.id)}>
                      I Am Safe
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => deleteSchedule(s.id)}>
                      Delete
                    </button>
                  </div>
                </div>
                <p className="muted" style={{ margin: '8px 0 0' }}>
                  Next Deadline: {new Date(s.nextDueAt).toLocaleString()} | Grace Period: {s.gracePeriodMinutes} min
                </p>
              </div>
            );
          })
        )}
      </div>

      <div className="card">
        <h2>Check-In &amp; Missed-Check-In Timeline</h2>
        {timeline.length === 0 ? (
          <p className="muted">No check-in events recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Due Time</th>
                  <th>Status</th>
                  <th>Notification Status</th>
                  <th>Details</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map((ev) => (
                  <tr key={ev.id}>
                    <td>{new Date(ev.dueAt).toLocaleString()}</td>
                    <td>
                      <span
                        className={`badge ${
                          ev.status === 'completed'
                            ? 'badge-success'
                            : ev.status === 'missed'
                              ? 'badge-danger'
                              : ev.status === 'grace_period'
                                ? 'badge-warning'
                                : 'badge-info'
                        }`}
                      >
                        {ev.status}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          ev.notificationStatus === 'sent'
                            ? 'badge-success'
                            : ev.notificationStatus === 'failed'
                              ? 'badge-danger'
                              : 'badge-neutral'
                        }`}
                      >
                        {ev.notificationStatus}
                      </span>
                    </td>
                    <td className="muted">{ev.notificationDetail || (ev.completedAt ? `Completed ${new Date(ev.completedAt).toLocaleString()}` : '—')}</td>
                    <td>
                      {ev.notificationStatus === 'failed' && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => retryNotification(ev.id)}
                        >
                          Retry Notification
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
