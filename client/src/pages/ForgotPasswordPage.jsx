import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client.js';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [config, setConfig] = useState({ emailConfigured: true, requiredEnvVars: [] });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/auth/password-reset-config')
      .then((res) => setConfig(res))
      .catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const res = await apiRequest('/auth/forgot-password', {
        method: 'POST',
        body: { email },
      });
      setMessage(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-box card">
      <h1>Forgot Password</h1>
      <p className="muted">
        Enter your registered email address to request a one-time password reset link (expires in 20 minutes).
      </p>

      {!config.emailConfigured && (
        <div className="alert alert-warning">
          <strong>Demo Mode — Email Provider Not Configured:</strong> Real password reset emails require configuring{' '}
          <code>{config.requiredEnvVars?.join(', ')}</code> on the server. No fake reset token is exposed to the browser.
        </div>
      )}

      {message && <div className="alert alert-success">{message}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="fp-email">Registered Email Address</label>
          <input
            id="fp-email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <button type="submit" className="btn" style={{ width: '100%' }} disabled={loading}>
          {loading ? 'Sending...' : 'Send Reset Link'}
        </button>
      </form>

      <div style={{ marginTop: 14 }}>
        <Link to="/login">Back to Sign In</Link>
      </div>
    </div>
  );
}
