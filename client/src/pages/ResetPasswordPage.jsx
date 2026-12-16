import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api/client.js';

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!token) {
      setError('Missing reset token in URL. Open the reset link directly from your email.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: { token, newPassword, confirmPassword },
      });
      setSuccess(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-box card">
      <h1>Reset Password</h1>

      {success ? (
        <div>
          <div className="alert alert-success">{success}</div>
          <Link to="/login" className="btn" style={{ width: '100%' }}>
            Return to Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit}>
          <p className="muted">
            Choose a strong new password (at least 8 characters with uppercase, lowercase, and a number).
          </p>
          {error && <div className="alert alert-error">{error}</div>}
          {!token && (
            <div className="alert alert-warning">
              No reset token found in this link. Request a reset link from the Forgot Password page.
            </div>
          )}

          <div className="form-group">
            <label htmlFor="rp-new">New Password</label>
            <div className="row">
              <input
                id="rp-new"
                type={showPassword ? 'text' : 'password'}
                className="input"
                style={{ flex: 1 }}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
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

          <div className="form-group">
            <label htmlFor="rp-confirm">Confirm New Password</label>
            <input
              id="rp-confirm"
              type={showPassword ? 'text' : 'password'}
              className="input"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn" style={{ width: '100%' }} disabled={loading || !token}>
            {loading ? 'Updating Password...' : 'Reset Password'}
          </button>
        </form>
      )}
    </div>
  );
}
