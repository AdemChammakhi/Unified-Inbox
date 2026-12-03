import React, { useId, useState } from "react";
import { Inbox, RefreshCw, Search, SlidersHorizontal, Pin } from "lucide-react";
import { SORT_MODES } from "../constants/leadQualification";
import { STAGES, TYPOLOGIES } from "../constants/pipeline";
import PlatformIcon from "./PlatformIcon";

const CHANNELS = { instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp", email: "E-mail" };

export function ChannelSelector({ active, onChange, unread, dispatches = {} }) {
  return <div className="channel-selector" role="group" aria-label="Canal de conversation">
    {Object.entries(CHANNELS).map(([key, label]) => <button key={key} type="button" aria-pressed={active === key} onClick={() => onChange(key)}>
      <PlatformIcon platform={key} size={17} /><span>{label}</span>
      {unread[key] > 0 && <small title="Non lues">{unread[key]}</small>}
      {dispatches[key] > 0 && <small title="Discussions attribuées à traiter"><Pin size={10} />{dispatches[key]}</small>}
    </button>)}
  </div>;
}

export function ConversationTools({ count, loading, refresh, search, setSearch, sort, setSort, stage, setStage, typology, setTypology }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const filters = Number(stage !== "all") + Number(typology !== "all");
  return <div className="conversation-tools">
    <div className="conversation-tools-title"><h2>Discussions</h2>{!loading && <span className="list-count">{count}</span>}
      <button type="button" className="ui-icon-button" onClick={refresh} aria-label="Actualiser les discussions" title="Actualiser"><RefreshCw size={15} /></button>
    </div>
    <div className="conversation-search">
      <label><Search size={16} /><input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher une discussion" aria-label="Rechercher une discussion" /></label>
      <button type="button" className="ui-icon-button" aria-label={"Trier et filtrer" + (filters ? " (" + filters + ")" : "")} title="Trier et filtrer"
        aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}><SlidersHorizontal size={16} />{filters > 0 && <b>{filters}</b>}</button>
    </div>
    {expanded && <div id={id} className="conversation-filters">
      <label>Ordre des discussions<select value={sort} onChange={e => setSort(e.target.value)}>{SORT_MODES.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
      <label>Étape<select value={stage} onChange={e => setStage(e.target.value)}><option value="all">Toutes les étapes</option>{STAGES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
      <label>Typologie<select value={typology} onChange={e => setTypology(e.target.value)}><option value="all">Toutes les typologies</option><option value="none">Non renseignée</option>{TYPOLOGIES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
      {filters > 0 && <button className="text-action" onClick={() => { setStage("all"); setTypology("all"); }}>Effacer les filtres</button>}
    </div>}
  </div>;
}

export function EmptyThread() {
  return <div className="empty-thread"><span><Inbox size={27} strokeWidth={1.5} /></span><h2>Aucune discussion ouverte</h2><p>Sélectionnez une discussion pour lire les messages.</p></div>;
}

const olderDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
export function conversationTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (!minutes) return "À l’instant";
  if (minutes < 60) return "Il y a " + minutes + " min";
  if (minutes < 1440) return "Il y a " + Math.floor(minutes / 60) + " h";
  if (minutes < 10080) return "Il y a " + Math.floor(minutes / 1440) + " j";
  return olderDate.format(date);
}

export function ThreadFields({ stage, typology, onChange }) {
  return <>
    <label className="thread-field">Étape
      <select value={stage} aria-label="Étape du dossier" onChange={e => onChange({ classification: e.target.value })}>
        {STAGES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
    </label>
    <label className="thread-field">Typologie
      <select value={typology || ""} aria-label="Typologie de la demande" onChange={e => onChange({ typologie: e.target.value })}>
        <option value="">À préciser</option>
        {TYPOLOGIES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
    </label>
  </>;
}

export function ThreadStatus({ conversation, platform, failed, onRetry }) {
  if (failed) return <p className="history-status" role="alert">
    Impossible d’actualiser les messages. <button type="button" className="text-action" onClick={onRetry}>Réessayer</button>
  </p>;
  if (conversation.messages?.length) return null;
  return <p className="history-status" role="status">
    {platform === "email" || conversation._messagesLoaded ? "Aucun message dans cette discussion." : "Chargement des messages…"}
  </p>;
}
