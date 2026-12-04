import React from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const ProtectedRoute = ({ children, allowedRole, allowedRoles }) => {
  const { user, loading } = useAuth();

  if (loading)
    return <div className="route-loading" role="status">Chargement…</div>;

  if (!user) return <Navigate to="/login" replace />;

  if ((allowedRole && user.role !== allowedRole) || (allowedRoles && !allowedRoles.includes(user.role))) {
    // Redirect to correct dashboard
    return <Navigate to={`/${user.role}`} replace />;
  }

  return children;
};

export default ProtectedRoute;
