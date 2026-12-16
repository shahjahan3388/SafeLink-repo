import { useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function NearbyHelpPage() {
  const [category, setCategory] = useState('hospital');
  const [area, setArea] = useState('');
  const [coords, setCoords] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function runSearch({ useCoords, customArea }) {
    setError('');
    setLoading(true);
    try {
      const params = new URLSearchParams({ category });
      if (useCoords) {
        params.set('lat', String(useCoords.latitude));
        params.set('lng', String(useCoords.longitude));
      } else if (customArea) {
        params.set('area', customArea);
      }
      const res = await apiRequest(`/places?${params.toString()}`);
      setResult(res);
    } catch (err) {
      setResult(null);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleUseMyLocation() {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation is unavailable. Use the manual city/area search below.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        setCoords(c);
        runSearch({ useCoords: c });
      },
      (err) => {
        setError(`Location permission denied (${err.message}). Please enter a city or area manually below.`);
      },
      { timeout: 10000 }
    );
  }

  function handleManualSearch(e) {
    e.preventDefault();
    if (!area.trim()) {
      setError('Enter a city or neighborhood in Pakistan (e.g., F-6 Islamabad, Gulberg Lahore).');
      return;
    }
    runSearch({ customArea: area.trim() });
  }

  return (
    <div>
      <h1>Nearby Help Finder</h1>
      <p className="muted">
        Find hospitals, clinics, pharmacies, police stations, and fire stations queried live from a documented maps/places
        provider. SafeLink never fabricates facilities, hours, or bed availability.
      </p>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
            <label htmlFor="nh-cat">Category</label>
            <select
              id="nh-cat"
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="hospital">Hospitals</option>
              <option value="clinic">Clinics</option>
              <option value="pharmacy">Pharmacies</option>
              <option value="police">Police Stations</option>
              <option value="fire_station">Fire Stations</option>
              <option value="all">All Help Categories</option>
            </select>
          </div>

          <div style={{ alignSelf: 'flex-end' }}>
            <button type="button" className="btn" onClick={handleUseMyLocation} disabled={loading}>
              Use My Current Location
            </button>
          </div>
        </div>

        <form onSubmit={handleManualSearch} className="row">
          <div className="form-group" style={{ flex: 1, marginBottom: 0, minWidth: 220 }}>
            <label htmlFor="nh-area">Manual City / Area Fallback</label>
            <input
              id="nh-area"
              className="input"
              placeholder="e.g., Blue Area Islamabad, Clifton Karachi, Model Town Lahore"
              value={area}
              onChange={(e) => setArea(e.target.value)}
            />
          </div>
          <div style={{ alignSelf: 'flex-end' }}>
            <button type="submit" className="btn btn-secondary" disabled={loading}>
              {loading ? 'Searching...' : 'Search Area'}
            </button>
          </div>
        </form>

        {coords && (
          <p className="muted" style={{ marginTop: 10, marginBottom: 0 }}>
            Last GPS fix: {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}
          </p>
        )}
      </div>

      {loading && <div className="card">Querying places provider...</div>}

      {result && !loading && (
        <div className="card">
          <div className="space-between" style={{ marginBottom: 12 }}>
            <div>
              <strong>Source:</strong> {result.source} ({result.provider})
            </div>
            <span className="muted">Updated: {new Date(result.lastUpdatedAt).toLocaleString()}</span>
          </div>

          {result.places.length === 0 ? (
            <p className="muted">No matching places were returned by the provider for this search.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Category</th>
                    <th>Address</th>
                    <th>Distance</th>
                    <th>Directions</th>
                  </tr>
                </thead>
                <tbody>
                  {result.places.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>
                        <span className="badge badge-info">{p.category}</span>
                      </td>
                      <td>{p.address}</td>
                      <td>{p.distanceMeters !== null ? `${(p.distanceMeters / 1000).toFixed(2)} km` : '—'}</td>
                      <td>
                        {p.directionsUrl ? (
                          <a href={p.directionsUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
                            Open Directions
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
