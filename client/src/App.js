import React, { lazy, Suspense } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import Login from "./pages/Login";
import ProtectedRoute from "./components/ProtectedRoute";
import { useAuth } from "./context/AuthContext";

const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const ManagerDashboard = lazy(() => import("./pages/ManagerDashboard"));
const MarketingDashboard = lazy(() => import("./pages/MarketingDashboard"));
const TermsOfService = lazy(() => import("./pages/TermsOfService"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const Inbox = lazy(() => import("./pages/Inbox"));
const Support = lazy(() => import("./pages/Support"));
const Agenda = lazy(() => import("./pages/Agenda"));
const Leads = lazy(() => import("./pages/Leads"));
const Accounts = lazy(() => import("./pages/Accounts"));
const Partners = lazy(() => import("./pages/Partners"));
const Templates = lazy(() => import("./pages/Templates"));
const Reports = lazy(() => import("./pages/Reports"));

const RootRedirect = () => {
  const { user, loading } = useAuth();
  if (loading)
    return <div className="route-loading" role="status">Chargement…</div>;
  if (user) return <Navigate to={`/${user.role}`} replace />;
  return <Navigate to="/login" replace />;
};

function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <div className="app-container">
        <Suspense fallback={<div className="route-loading" role="status">Chargement…</div>}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />

            <Route
              path="/inbox"
              element={
                <ProtectedRoute>
                  <Inbox />
                </ProtectedRoute>
              }
            />

            <Route
              path="/support"
              element={
                <ProtectedRoute>
                  <Support />
                </ProtectedRoute>
              }
            />

            <Route path="/agenda" element={<ProtectedRoute><Agenda /></ProtectedRoute>} />
            <Route path="/rapports" element={<ProtectedRoute allowedRoles={["admin", "manager", "marketing"]}><Reports /></ProtectedRoute>} />

            <Route
              path="/leads"
              element={
                <ProtectedRoute>
                  <Leads />
                </ProtectedRoute>
              }
            />

            <Route
              path="/partenaires"
              element={
                <ProtectedRoute>
                  <Partners />
                </ProtectedRoute>
              }
            />

            <Route
              path="/modeles"
              element={
                <ProtectedRoute>
                  <Templates />
                </ProtectedRoute>
              }
            />

            <Route
              path="/accounts"
              element={
                <ProtectedRoute allowedRole="admin">
                  <Accounts />
                </ProtectedRoute>
              }
            />

            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRole="admin">
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />

            <Route
              path="/manager"
              element={
                <ProtectedRoute allowedRole="manager">
                  <ManagerDashboard />
                </ProtectedRoute>
              }
            />

            <Route
              path="/marketing"
              element={
                <ProtectedRoute allowedRole="marketing">
                  <MarketingDashboard />
                </ProtectedRoute>
              }
            />

            <Route path="/" element={<RootRedirect />} />
            <Route path="*" element={<RootRedirect />} />
          </Routes>
        </Suspense>
      </div>
    </Router>
  );
}

export default App;
