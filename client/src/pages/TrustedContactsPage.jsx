import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function TrustedContactsPage() {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState({
    name: '',
    relationship: '',
    phone: '',
    email: '',
    notifyConsent: true,
  });

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest('/contacts');
      setContacts(res.contacts);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiRequest('/contacts', { method: 'POST', body: form });
      setForm({ name: '', relationship: '', phone: '', email: '', notifyConsent: true });
      setSuccess('Trusted contact added.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(id) {
    setError('');
    try {
      await apiRequest(`/contacts/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h1>Trusted Contacts</h1>
      <p className="muted">
        Add family or trusted friends for consent-based location sharing and safety check-in alerts.
      </p>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card">
        <h2>Add Trusted Contact</h2>
        <form onSubmit={handleAdd}>
          <div className="grid-cards">
            <div className="form-group">
              <label htmlFor="tc-name">Name</label>
              <input
                id="tc-name"
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="tc-rel">Relationship</label>
              <input
                id="tc-rel"
                className="input"
                placeholder="e.g. Sister, Friend"
                value={form.relationship}
                onChange={(e) => setForm({ ...form, relationship: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="tc-phone">Phone Number</label>
              <input
                id="tc-phone"
                className="input"
                placeholder="+923001234567"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="tc-email">Email (for SafeLink sharing &amp; check-in alerts)</label>
              <input
                id="tc-email"
                type="email"
                className="input"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.notifyConsent}
              onChange={(e) => setForm({ ...form, notifyConsent: e.target.checked })}
            />
            <span>Contact consented to receive safety check-in notifications</span>
          </label>

          <button type="submit" className="btn">
            Add Contact
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Saved Trusted Contacts</h2>
        {loading ? (
          <p>Loading contacts...</p>
        ) : contacts.length === 0 ? (
          <p className="muted">No trusted contacts added yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Relationship</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>SafeLink Account</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.relationship}</td>
                    <td>{c.phone}</td>
                    <td>{c.email || '—'}</td>
                    <td>
                      <span className={`badge ${c.linkedUserId ? 'badge-success' : 'badge-neutral'}`}>
                        {c.linkedUserId ? 'Linked User' : 'External Contact'}
                      </span>
                    </td>
                    <td>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(c.id)}>
                        Remove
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
