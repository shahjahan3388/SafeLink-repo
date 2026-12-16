import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function LocationSharingPage() {
  const [contacts, setContacts] = useState([]);
  const [myShares, setMyShares] = useState([]);
  const [sharedWithMe, setSharedWithMe] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [consent, setConsent] = useState(false);
  const [previewLocation, setPreviewLocation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const watchIdRef = useRef(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [cRes, sRes] = await Promise.all([apiRequest('/contacts'), apiRequest('/location-shares')]);
      setContacts(cRes.contacts);
      setMyShares(sRes.myShares);
      setSharedWithMe(sRes.sharedWithMe);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  function toggleContact(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function requestPermissionAndPreview() {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPreviewLocation({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        });
      },
      (err) => {
        setError(
          `Location permission denied or unavailable (${err.message}). Sharing cannot capture GPS without your permission.`
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function startSharing(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest('/location-shares', {
        method: 'POST',
        body: {
          selectedContactIds: selectedIds,
          durationMinutes: Number(durationMinutes),
          consent,
          initialLocation: previewLocation || undefined,
        },
      });
      const share = res.share;
      setSuccess(`Live location sharing started (expires ${new Date(share.expiresAt).toLocaleTimeString()}).`);
      setConsent(false);

      // Start foreground watch while tab remains open and sharing is active
      if (navigator.geolocation) {
        if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = navigator.geolocation.watchPosition(
          async (pos) => {
            try {
              await apiRequest(`/location-shares/${share.id}/updates`, {
                method: 'POST',
                body: {
                  latitude: pos.coords.latitude,
                  longitude: pos.coords.longitude,
                  accuracy: Math.round(pos.coords.accuracy),
                },
              });
              loadAll();
            } catch {
              if (watchIdRef.current !== null) {
                navigator.geolocation.clearWatch(watchIdRef.current);
                watchIdRef.current = null;
              }
            }
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 15000 }
        );
      }

      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function stopSharing(id) {
    setError('');
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    try {
      await apiRequest(`/location-shares/${id}/stop`, { method: 'POST' });
      setSuccess('Location sharing stopped immediately.');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendManualUpdate(id) {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation is unavailable in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await apiRequest(`/location-shares/${id}/updates`, {
            method: 'POST',
            body: {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: Math.round(pos.coords.accuracy),
            },
          });
          setSuccess('Latest location updated.');
          loadAll();
        } catch (err) {
          setError(err.message);
        }
      },
      (err) => setError(`Geolocation failed: ${err.message}`)
    );
  }

  return (
    <div>
      <h1>Consent-Based Live Location Sharing</h1>
      <div className="alert alert-info">
        Browser geolocation works only with your permission over HTTPS/localhost while this page is open. Continuous
        background tracking when the browser is closed is not possible on the web and requires a supported Android app
        with explicit background location permission.
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card">
        <h2>Start New Location Share</h2>
        <form onSubmit={startSharing}>
          <div className="form-group">
            <label>1. Choose Trusted Contacts</label>
            {contacts.length === 0 ? (
              <p className="muted">Add at least one trusted contact first.</p>
            ) : (
              <div className="row">
                {contacts.map((c) => (
                  <label key={c.id} className="checkbox-row" style={{ marginRight: 14 }}>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(c.id)}
                      onChange={() => toggleContact(c.id)}
                    />
                    <span>
                      {c.name} ({c.relationship})
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="form-group" style={{ maxWidth: 260 }}>
            <label htmlFor="ls-duration">2. Duration (auto-expires)</label>
            <select
              id="ls-duration"
              className="select"
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
            >
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={60}>1 hour</option>
              <option value={240}>4 hours</option>
            </select>
          </div>

          <div className="form-group">
            <label>3. Permission &amp; Preview What Will Be Shared</label>
            <div className="row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={requestPermissionAndPreview}>
                Request Browser Location Permission &amp; Preview
              </button>
              {previewLocation ? (
                <span className="badge badge-success">
                  Preview: {previewLocation.latitude.toFixed(5)}, {previewLocation.longitude.toFixed(5)} (±
                  {previewLocation.accuracy}m)
                </span>
              ) : (
                <span className="muted">No coordinates captured yet.</span>
              )}
            </div>
          </div>

          <label className="checkbox-row">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
            <span>
              I consent to share my coordinates and update time with the selected trusted contact(s) for {durationMinutes}{' '}
              minutes.
            </span>
          </label>

          <button type="submit" className="btn" disabled={!consent || selectedIds.length === 0}>
            Start Sharing Location
          </button>
        </form>
      </div>

      <div className="card">
        <div className="space-between">
          <h2>My Location Shares</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
            Refresh
          </button>
        </div>

        {loading ? (
          <p>Loading shares...</p>
        ) : myShares.length === 0 ? (
          <p className="muted">You have not created any location shares yet.</p>
        ) : (
          myShares.map((s) => (
            <div key={s.id} className="card" style={{ marginTop: 12 }}>
              <div className="space-between">
                <div>
                  <span className={`badge ${s.status === 'active' ? 'badge-success' : 'badge-neutral'}`}>
                    {s.status}
                  </span>{' '}
                  <strong>Contacts:</strong> {s.selectedContacts.map((c) => c.name).join(', ')}
                </div>
                {s.status === 'active' && (
                  <div className="row">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => sendManualUpdate(s.id)}>
                      Push Location Update
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => stopSharing(s.id)}>
                      Stop Sharing
                    </button>
                  </div>
                )}
              </div>
              <p className="muted" style={{ margin: '8px 0 0' }}>
                Started: {new Date(s.startedAt).toLocaleString()} | Expires: {new Date(s.expiresAt).toLocaleString()}
                {s.latestUpdate && (
                  <>
                    {' '}
                    | Latest: {s.latestUpdate.latitude.toFixed(5)}, {s.latestUpdate.longitude.toFixed(5)} at{' '}
                    {new Date(s.latestUpdate.recordedAt).toLocaleTimeString()}
                  </>
                )}
              </p>
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>Shared With Me (as Trusted Contact)</h2>
        {sharedWithMe.length === 0 ? (
          <p className="muted">No active or recent location shares from other users.</p>
        ) : (
          sharedWithMe.map((s) => (
            <div key={s.id} className="card" style={{ marginTop: 10 }}>
              <div className="space-between">
                <strong>From: {s.ownerName}</strong>
                <span className={`badge ${s.status === 'active' ? 'badge-success' : 'badge-neutral'}`}>
                  {s.status}
                </span>
              </div>
              {s.latestUpdate ? (
                <p style={{ margin: '8px 0 0' }}>
                  Latest coordinates: <strong>{s.latestUpdate.latitude.toFixed(5)}, {s.latestUpdate.longitude.toFixed(5)}</strong>{' '}
                  (updated {new Date(s.latestUpdate.recordedAt).toLocaleString()})
                </p>
              ) : (
                <p className="muted">No coordinate updates sent yet.</p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
