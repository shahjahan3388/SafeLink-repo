import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx';
import ResetPasswordPage from './pages/ResetPasswordPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import TrustedContactsPage from './pages/TrustedContactsPage.jsx';
import SosPage from './pages/SosPage.jsx';
import LocationSharingPage from './pages/LocationSharingPage.jsx';
import NearbyHelpPage from './pages/NearbyHelpPage.jsx';
import IncidentReportsPage from './pages/IncidentReportsPage.jsx';
import FirstAidLibraryPage from './pages/FirstAidLibraryPage.jsx';
import EmergencyContactsPage from './pages/EmergencyContactsPage.jsx';
import DisasterAlertsPage from './pages/DisasterAlertsPage.jsx';
import SafetyCheckInsPage from './pages/SafetyCheckInsPage.jsx';
import ResponderPortalPage from './pages/ResponderPortalPage.jsx';
import AdminDashboardPage from './pages/AdminDashboardPage.jsx';

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="card">Checking session...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

function AppRoutes() {
  const { user, loading } = useAuth();

  return (
    <Layout>
      <Routes>
        <Route
          path="/login"
          element={!loading && user ? <Navigate to="/" replace /> : <LoginPage />}
        />
        <Route
          path="/register"
          element={!loading && user ? <Navigate to="/" replace /> : <RegisterPage />}
        />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/first-aid" element={<FirstAidLibraryPage />} />
        <Route path="/emergency-contacts" element={<EmergencyContactsPage />} />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/contacts"
          element={
            <ProtectedRoute>
              <TrustedContactsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/sos"
          element={
            <ProtectedRoute>
              <SosPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/location-sharing"
          element={
            <ProtectedRoute>
              <LocationSharingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/nearby-help"
          element={
            <ProtectedRoute>
              <NearbyHelpPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/incidents"
          element={
            <ProtectedRoute>
              <IncidentReportsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/disaster-alerts"
          element={
            <ProtectedRoute>
              <DisasterAlertsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/check-ins"
          element={
            <ProtectedRoute>
              <SafetyCheckInsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/responder"
          element={
            <ProtectedRoute roles={['responder', 'admin']}>
              <ResponderPortalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute roles={['admin']}>
              <AdminDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
