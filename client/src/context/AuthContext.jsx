import { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState({
    liveIntegrationsVerified: false,
    demoBanner:
      'DEMO — no emergency services are contacted until real integrations are approved and tested.',
  });

  useEffect(() => {
    apiRequest('/health')
      .then((h) => setHealth(h))
      .catch(() => {});

    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiRequest('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => {
        setStoredToken('');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }

  async function register(payload) {
    const res = await apiRequest('/auth/register', {
      method: 'POST',
      body: payload,
    });
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }

  function logout() {
    setStoredToken('');
    setUser(null);
  }

  async function refreshUser() {
    const res = await apiRequest('/auth/me');
    setUser(res.user);
    return res.user;
  }

  return (
    <AuthContext.Provider value={{ user, loading, health, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
