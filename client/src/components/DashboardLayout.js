import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  BookOpen, Building2, CalendarDays, ChartNoAxesColumn, ChevronsLeft,
  ChevronsRight, ContactRound, FileChartColumn, Inbox, LifeBuoy, LogOut, Menu, Moon, Sun, Users, X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import Brand from "./Brand";

const ROLE_NAMES = { admin: "Administration", manager: "Responsable", marketing: "Commercial" };

export default function DashboardLayout({ children, noPadding = false }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const dialog = useRef(null);
  const [compact, setCompact] = useState(() => localStorage.getItem("medtours.nav.compact") === "true");
  const manager = user?.role === "manager";
  const dashboard = "/" + user.role;
  const currentView = new URLSearchParams(search).get("vue") || "chats";
  const report = new URLSearchParams(search).get("rapport") || "accueil";
  const onKpi = pathname === "/rapports" && ["accueil","prospects","leads","appels","agents"].includes(report);
  const groups = [
    ["Relation client", [
      { to: manager ? "/manager?vue=chats" : "/inbox", label: "Conversations", icon: Inbox,
        active: manager ? pathname === "/manager" && currentView === "chats" : pathname === "/inbox" },
      { to: "/leads", label: "Prospects", icon: ContactRound },
      { to: "/agenda", label: "Rendez-vous", icon: CalendarDays },
    ]],
    ["Pilotage", [
      { to: "/rapports?rapport=accueil", label: "Tableau de bord", icon: ChartNoAxesColumn, active: onKpi },
      { to: manager ? "/manager?vue=analytics" : dashboard, label: "Activité de l’équipe", icon: Users,
        active: pathname === dashboard && (!manager || currentView !== "chats") },
      { to: "/rapports?rapport=commercial", label: "Rapports de l’agence", icon: FileChartColumn, active: pathname === "/rapports" && !onKpi },
      ...(user.role === "admin" ? [{ to: "/accounts", label: "Comptes équipe", icon: Users }] : []),
    ]],
    ["Ressources", [
      { to: "/partenaires", label: "Agences & partenaires", icon: Building2 },
      { to: "/modeles", label: "Modèles de messages", icon: BookOpen },
      { to: "/support", label: "Assistance", icon: LifeBuoy },
    ]],
  ];
  const isCurrent = (item) => item.active ?? pathname === item.to;
  const current = groups.flatMap(([, items]) => items).find(isCurrent)?.label || "Espace agence";
  const themeLabel = theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre";
  const ThemeIcon = theme === "dark" ? Sun : Moon;
  const closeMenu = () => dialog.current?.close();
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 761px)");
    const onChange = () => { if (wide.matches) dialog.current?.close(); };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);
  const toggleCompact = () => {
    setCompact(!compact);
    localStorage.setItem("medtours.nav.compact", String(!compact));
  };

  function navigation(small, mobile = false) {
    return (
      <>
        <div className="workspace-brand-row">
          <Link to={manager ? "/manager?vue=chats" : "/inbox"} onClick={closeMenu} title="Conversations">
            <Brand compact={small} />
          </Link>
          {mobile && <button type="button" className="ui-icon-button" onClick={closeMenu} aria-label="Fermer le menu"><X size={19} /></button>}
        </div>
        <nav className="workspace-nav" aria-label="Navigation principale">
          {groups.map(([label, items]) => (
            <div className="nav-group" key={label} role="group" aria-label={label}>
              {!small && <div className="nav-group-label">{label}</div>}
              {items.map((item) => (
                <Link key={item.to} to={item.to} onClick={closeMenu}
                  className={"workspace-link" + (isCurrent(item) ? " is-current" : "")}
                  aria-current={isCurrent(item) ? "page" : undefined} aria-label={item.label} title={small ? item.label : undefined}>
                  <item.icon size={18} strokeWidth={1.7} />
                  {!small && <span>{item.label}</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="workspace-account">
          <div className="workspace-person" title={[user.firstName, user.lastName].filter(Boolean).join(" ")}>
            <span className="workspace-avatar">{(user.firstName?.[0] || "") + (user.lastName?.[0] || "")}</span>
            {!small && <span className="person-text"><strong>{user.firstName} {user.lastName}</strong><small>{ROLE_NAMES[user.role]}</small></span>}
          </div>
          <div className="workspace-tools">
            <button type="button" className="ui-icon-button" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}><ThemeIcon size={17} /></button>
            {!mobile && <button type="button" className="ui-icon-button" onClick={toggleCompact} aria-label={small ? "Déployer la navigation" : "Réduire la navigation"} title={small ? "Déployer la navigation" : "Réduire la navigation"}>{small ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}</button>}
            <button type="button" className="ui-icon-button" onClick={() => { closeMenu(); logout(); navigate("/login", { replace: true }); }} aria-label="Déconnexion" title="Déconnexion"><LogOut size={17} /></button>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="workspace-shell">
      <a className="skip-content" href="#workspace-content">Aller au contenu</a>
      <aside className={"workspace-rail" + (compact ? " is-compact" : "")}>{navigation(compact)}</aside>
      <header className="mobile-workspace-bar">
        <button type="button" className="ui-icon-button" aria-label="Ouvrir le menu" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}><Menu size={21} /></button>
        <Brand /><span>{current}</span>
      </header>
      <dialog ref={dialog} className="workspace-drawer" aria-label="Navigation Medtours" onClick={(e) => { if (e.target === dialog.current) closeMenu(); }}>
        <div className="drawer-inner">{navigation(false, true)}</div>
      </dialog>
      <main id="workspace-content" tabIndex={-1} className={"main-content" + (noPadding ? " no-padding" : "")}>{children}</main>
    </div>
  );
}
