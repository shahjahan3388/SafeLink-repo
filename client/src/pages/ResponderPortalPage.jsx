import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function ResponderPortalPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      const res = await apiRequest('/responder/summary');
      setData(res);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function updateSos(id, status) {
    try {
      await apiRequest(`/sos/${id}/status`, { method: 'PATCH', body: { status } });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateIncident(id, status) {
    try {
      await apiRequest(`/incidents/${id}`, { method: 'PATCH', body: { status } });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="card">Loading responder portal...</div>;

  return (
    <div>
      <h1>Responder Portal</h1>
      <div className="alert alert-info">
        Signed in responder scope: <strong>{data.responderRole}</strong>. Access is logged in the audit trail, and
        incidents are filtered to your assigned role.
      </div>

      <div className="card">
        <h2>SOS Alerts Queue</h2>
        {data.sosAlerts.length === 0 ? (
          <p className="muted">No SOS alerts in queue.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Citizen</th>
                  <th>Note</th>
                  <th>Coordinates</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.sosAlerts.map((s) => (
                  <tr key={s.id}>
                    <td>{s.ownerName}</td>
                    <td>{s.note || '—'}</td>
                    <td>{s.latitude !== null ? `${s.latitude.toFixed(4)}, ${s.longitude.toFixed(4)}` : 'Not consented'}</td>
                    <td>
                      <span className="badge badge-warning">{s.status}</span>
                    </td>
                    <td className="row">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => updateSos(s.id, 'acknowledged')}>
                        Acknowledge
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => updateSos(s.id, 'resolved')}>
                        Resolve
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Role-Matched Incident Reports</h2>
        {data.incidents.length === 0 ? (
          <p className="muted">No incident reports assigned to your role.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Description</th>
                  <th>Area</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.incidents.map((inc) => (
                  <tr key={inc.id}>
                    <td>{inc.type}</td>
                    <td>{inc.description}</td>
                    <td>{inc.approximateArea || 'Not shared'}</td>
                    <td>
                      <span className="badge badge-info">{inc.status}</span>
                    </td>
                    <td className="row">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => updateIncident(inc.id, 'under_review')}>
                        Review
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => updateIncident(inc.id, 'resolved')}>
                        Resolve
                      </button>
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
