import React, { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, Moon, Sun } from "lucide-react";
import Brand from "../components/Brand";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

export default function Login() {
  const { login, user, loading: authLoading } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const reportSearch = useLocation().state?.reportSearch;
  const destination = (role) => typeof reportSearch === "string"
    ? { pathname: "/rapports", search: reportSearch } : "/" + role;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (authLoading) return <main className="signin-page" aria-busy="true">Chargement…</main>;
  if (user) return <Navigate to={destination(user.role)} replace />;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const account = await login(email.trim(), password);
      navigate(destination(account.role), { replace: true });
    } catch (err) {
      setError(err.response?.status === 401 ? "L’adresse e-mail ou le mot de passe est incorrect." :
        err.response?.data?.message || "Connexion impossible. Réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  }
  const themeLabel = theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre";
  return (
    <main className="signin-page">
      <header className="signin-top"><Brand /><button type="button" className="ui-icon-button" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>{theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}</button></header>
      <section className="signin-panel" aria-labelledby="signin-title">
        <span className="signin-rule" aria-hidden="true" />
        <h1 id="signin-title">Espace agence</h1>
        <p>Connectez-vous avec votre compte Medtours.</p>
        <form onSubmit={submit}>
          <label className="ui-field" htmlFor="signin-email">Adresse e-mail</label>
          <input id="signin-email" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required />
          <label className="ui-field" htmlFor="signin-password">Mot de passe</label>
          <div className="signin-password">
            <input id="signin-password" type={visible ? "text" : "password"} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
            <button type="button" className="ui-icon-button" aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
          </div>
          {error && <p className="ui-error" role="alert">{error}</p>}
          <button className="ui-button ui-primary signin-submit" type="submit" disabled={busy}>{busy ? "Connexion en cours…" : "Se connecter"}<ArrowRight size={17} /></button>
        </form>
      </section>
      <footer className="signin-footer"><Link to="/terms">Conditions d’utilisation</Link><Link to="/privacy">Confidentialité</Link></footer>
    </main>
  );
}
