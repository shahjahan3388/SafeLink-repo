import { useEffect, useState } from 'react';
import { PhoneCall } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function EmergencyContactsPage() {
  const { user } = useAuth();
  const [region, setRegion] = useState(user?.region || 'all');
  const [regions, setRegions] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reportingId, setReportingId] = useState(null);
  const [reportNote, setReportNote] = useState('');
  const [reportMsg, setReportMsg] = useState('');

  async function load(selectedRegion) {
    setLoading(true);
    setError('');
    try {
      const q = selectedRegion && selectedRegion !== 'all' ? `?region=${encodeURIComponent(selectedRegion)}` : '';
      const res = await apiRequest(`/emergency-contacts${q}`);
      setRegions(res.regions);
      setContacts(res.contacts);
      setNotice(res.notice);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(region);
  }, [region]);

  async function submitIncorrectReport(id) {
    setError('');
    setReportMsg('');
    try {
      const res = await apiRequest(`/emergency-contacts/${id}/report-incorrect`, {
        method: 'POST',
        body: { note: reportNote },
      });
      setReportingId(null);
      setReportNote('');
      setReportMsg(res.message);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h1>Verified Emergency Call Shortcuts</h1>
      <div className="alert alert-info">
        {notice || 'Tap a verified number to open your phone dialer (tel: link). SafeLink never places silent calls.'}
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {reportMsg && <div className="alert alert-success">{reportMsg}</div>}

      <div className="card">
        <div className="form-group" style={{ maxWidth: 280, marginBottom: 0 }}>
          <label htmlFor="ec-region">Filter by Region</label>
          <select id="ec-region" className="select" value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="all">All Regions</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="card">Loading verified numbers...</div>
      ) : contacts.length === 0 ? (
        <div className="card muted">No verified emergency contacts are published for this region yet.</div>
      ) : (
        <div className="grid-cards">
          {contacts.map((c) => (
            <div key={c.id} className="card" style={{ marginBottom: 0 }}>
              <div className="space-between">
                <span className="badge badge-success">Verified</span>
                <span className="badge badge-neutral">{c.region}</span>
              </div>
              <h3 style={{ margin: '10px 0 4px' }}>{c.label}</h3>
              <p style={{ fontSize: '1.35rem', fontWeight: 700, margin: '4px 0 8px' }}>{c.phoneNumber}</p>
              <p className="muted" style={{ margin: '0 0 12px', fontSize: '0.84rem' }}>
                Source:{' '}
                <a href={c.sourceUrl} target="_blank" rel="noreferrer">
                  {c.sourceName}
                </a>
                <br />
                Verified on: {c.verifiedAt || 'Unknown'}
              </p>

              <div className="row">
                <a href={`tel:${c.phoneNumber.replace(/\s+/g, '')}`} className="btn btn-danger btn-sm">
                  <PhoneCall size={15} />
                  Call {c.phoneNumber}
                </a>
                {user && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setReportingId(c.id);
                      setReportNote('');
                    }}
                  >
                    Report Incorrect
                  </button>
                )}
              </div>

              {reportingId === c.id && (
                <div style={{ marginTop: 10 }}>
                  <input
                    className="input"
                    placeholder="What is wrong with this number?"
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                  />
                  <div className="row" style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => submitIncorrectReport(c.id)}
                    >
                      Submit Flag
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setReportingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
