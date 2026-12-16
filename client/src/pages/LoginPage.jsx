import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(demoEmail, demoPass) {
    setEmail(demoEmail);
    setPassword(demoPass);
    setError('');
  }

  return (
    <div className="auth-box card">
      <h1>Sign In to SafeLink Pakistan</h1>
      <p className="muted">Access your safety dashboard, trusted contacts, and emergency tools.</p>

      {error && <div className="alert alert-error">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="login-email">Email Address</label>
          <input
            id="login-email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>

        <div className="form-group">
          <label htmlFor="login-password">Password</label>
          <div className="row">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              className="input"
              style={{ flex: 1 }}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowPassword((s) => !s)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <div className="space-between" style={{ marginBottom: 14 }}>
          <Link to="/forgot-password">Forgot Password?</Link>
          <Link to="/register">Create account</Link>
        </div>

        <button type="submit" className="btn" style={{ width: '100%' }} disabled={submitting}>
          {submitting ? 'Signing in...' : 'Sign In'}
        </button>
      </form>

      <hr style={{ margin: '20px 0', border: 0, borderTop: '1px solid var(--border)' }} />
      <p className="muted" style={{ marginBottom: 8 }}>
        <strong>Demo Accounts (for evaluation):</strong>
      </p>
      <div className="row">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fillDemo('citizen@safelink.pk', 'SafeLink#2026')}
        >
          Citizen Demo
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fillDemo('contact@safelink.pk', 'SafeLink#2026')}
        >
          Trusted Contact Demo
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fillDemo('responder.medical@safelink.pk', 'Responder#2026')}
        >
          Medical Responder
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fillDemo('admin@safelink.pk', 'Admin#2026')}
        >
          Admin Demo
        </button>
      </div>
    </div>
  );
}
