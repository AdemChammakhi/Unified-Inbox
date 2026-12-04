import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const ProtectedRoute = ({ children, allowedRole, allowedRoles }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading)
    return <div className="route-loading" role="status">Chargement…</div>;

  if (!user) return <Navigate to="/login" state={location.pathname === "/rapports" ? { reportSearch: location.search } : undefined} replace />;

  if ((allowedRole && user.role !== allowedRole) || (allowedRoles && !allowedRoles.includes(user.role))) {
    // Redirect to correct dashboard
    return <Navigate to={`/${user.role}`} replace />;
  }

  return children;
};

export default ProtectedRoute;
