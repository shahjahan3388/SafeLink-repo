import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api/client.js';

const OFFLINE_CACHE_KEY = 'safelink_first_aid_offline_pack_v1';

export default function FirstAidLibraryPage() {
  const [topics, setTopics] = useState([]);
  const [disclaimer, setDisclaimer] = useState(
    'This offline guide provides general, reviewed first-aid information only and is NOT a substitute for professional emergency medical care.'
  );
  const [query, setQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState(null);
  const [sourceMode, setSourceMode] = useState('loading');
  const [cachedAt, setCachedAt] = useState(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [error, setError] = useState('');

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  async function loadTopics() {
    setError('');
    try {
      const res = await apiRequest('/first-aid/topics');
      setTopics(res.topics);
      setDisclaimer(res.disclaimer);
      const now = new Date().toISOString();
      localStorage.setItem(
        OFFLINE_CACHE_KEY,
        JSON.stringify({ topics: res.topics, disclaimer: res.disclaimer, cachedAt: now })
      );
      setCachedAt(now);
      setSourceMode('online_and_cached');
      if (!selectedSlug && res.topics.length > 0) {
        setSelectedSlug(res.topics[0].slug);
      }
    } catch {
      const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        setTopics(parsed.topics || []);
        if (parsed.disclaimer) setDisclaimer(parsed.disclaimer);
        setCachedAt(parsed.cachedAt);
        setSourceMode('offline_cache');
        if (!selectedSlug && parsed.topics?.length > 0) {
          setSelectedSlug(parsed.topics[0].slug);
        }
      } else {
        setSourceMode('unavailable');
        setError('Offline cache is not available yet. Open this page once while online to cache the reviewed library.');
      }
    }
  }

  useEffect(() => {
    loadTopics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return topics;
    return topics.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.steps.some((s) => s.toLowerCase().includes(q))
    );
  }, [topics, query]);

  const activeTopic = filtered.find((t) => t.slug === selectedSlug) || filtered[0] || null;

  return (
    <div>
      <h1>Offline First Aid Library</h1>
      <div className="alert alert-warning">
        <strong>Medical Disclaimer:</strong> {disclaimer}
      </div>

      <div className="card space-between">
        <div>
          <span className={`badge ${isOnline ? 'badge-success' : 'badge-warning'}`}>
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>{' '}
          <span className="muted">
            {sourceMode === 'offline_cache'
              ? `Loaded from offline cache (saved ${cachedAt ? new Date(cachedAt).toLocaleString() : 'earlier'})`
              : sourceMode === 'online_and_cached'
                ? `Synced & cached offline (${topics.length} reviewed topics)`
                : 'Checking cache...'}
          </span>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadTopics}>
          Refresh / Save Offline Pack
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="form-group">
          <label htmlFor="fa-search">Search First-Aid Topics (works offline)</label>
          <input
            id="fa-search"
            className="input"
            placeholder="Search bleeding, choking, heatstroke, burns, flood..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 260px', minWidth: 240 }}>
            <h3>Topics ({filtered.length})</h3>
            {filtered.length === 0 ? (
              <p className="muted">No topics matched your search.</p>
            ) : (
              filtered.map((t) => (
                <button
                  key={t.slug}
                  type="button"
                  onClick={() => setSelectedSlug(t.slug)}
                  className={`btn ${activeTopic?.slug === t.slug ? '' : 'btn-secondary'}`}
                  style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 8, textAlign: 'left' }}
                >
                  {t.title}
                </button>
              ))
            )}
          </div>

          <div style={{ flex: '2 1 420px', minWidth: 280 }}>
            {activeTopic ? (
              <div className="card" style={{ marginBottom: 0 }}>
                <span className="badge badge-info">{activeTopic.category}</span>
                <h2 style={{ marginTop: 8 }}>{activeTopic.title}</h2>
                <p>{activeTopic.summary}</p>
                <p className="muted">
                  <strong>Version:</strong> {activeTopic.contentVersion} | <strong>Reviewed by:</strong>{' '}
                  {activeTopic.reviewedBy} | <strong>Review Date:</strong> {activeTopic.reviewedAt}
                </p>

                <h3>Emergency Warning Signs</h3>
                <ul>
                  {activeTopic.warningSigns.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>

                <h3>Basic Steps</h3>
                <ol>
                  {activeTopic.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>

                <div className="alert alert-error" style={{ marginTop: 12, marginBottom: 0 }}>
                  <strong>When to seek professional help:</strong> {activeTopic.whenToSeekHelp}
                </div>
              </div>
            ) : (
              <p className="muted">Select a topic to read reviewed instructions.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
