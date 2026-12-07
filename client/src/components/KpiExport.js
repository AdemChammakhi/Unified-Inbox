import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Download, SlidersHorizontal, X } from "lucide-react";

const defaults = { items:null, periode:"rapport", debut:"", fin:"", separateur:";", tendances:false,
  filename:"indicateurs-medtours", caption:"Exporter en CSV" };

function savedOptions(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    const options = { ...defaults, items:Array.isArray(data?.items) ? data.items.filter(i=>typeof i==="string") : null };
    for (const field of ["caption","filename","debut","fin"]) if (typeof data?.[field]==="string") options[field]=data[field];
    if (["rapport","tout","7","30","dates"].includes(data?.periode)) options.periode=data.periode;
    if (data?.separateur===",") options.separateur=",";
    options.tendances=data?.tendances===true;
    return options;
  } catch { return defaults; }
}

function filename(text) {
  const stem = text.trim().replace(/\.csv$/i,"").replace(/[<>:"/\\|?*\u0000-\u001f]/g,"-").replace(/[. ]+$/g,"").slice(0,90);
  return (stem || defaults.filename)+".csv";
}

export default function KpiExport({ user, page, survey, period, requestOpen, clearRequest }) {
  const account = user._id || user.id || user.email;
  const key = "medtours:kpi-csv:1:"+account+":"+(survey ? "enquete" : "commercial");
  const [saved,setSaved] = useState(() => savedOptions(key));
  const [draft,setDraft] = useState(saved);
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const locked = useRef(false);
  const previousRequest = useRef(false);
  const [message,setMessage] = useState("");
  const dialog = useRef(null);
  const settingsButton = useRef(null);
  const headers = { Authorization:"Bearer "+user.token };
  const catalog = useQuery({
    queryKey:["kpi-csv-catalogue",account,user.role],
    queryFn:({signal}) => axios.get("/api/powerbi/dashboard/export/catalogue",{ headers,signal }).then(r => r.data),
    staleTime:300000,
  });
  const groups = catalog.data || [];
  const section = survey ? "satisfaction" : page;
  function chosen(options) {
    const eligible = groups.flatMap(g => g.items.map(i => i.id));
    if (options.items !== null) return eligible.filter(id => options.items.includes(id));
    return groups.filter(g => (g.id === "satisfaction") === survey).flatMap(g => g.items.map(i => i.id));
  }
  const selected = chosen(draft);
  const change = fields => setDraft(current => ({ ...current, ...fields }));
  function configure() {
    setMessage("");
    setDraft(saved);
    setOpen(true);
  }
  useEffect(() => {
    if (requestOpen && !previousRequest.current) {
      setDraft(saved);
      setOpen(true);
    }
    previousRequest.current = requestOpen;
  }, [requestOpen,saved]);
  useEffect(() => {
    if (open && !dialog.current.open) dialog.current.showModal();
    if (!open && dialog.current.open) dialog.current.close();
  }, [open]);
  function close() {
    setOpen(false);
    if (requestOpen) clearRequest();
    settingsButton.current?.focus();
  }
  function toggle(ids,on) {
    const next = new Set(selected);
    ids.forEach(id => on ? next.add(id) : next.delete(id));
    change({ items:[...next] });
  }
  function persist(options) {
    const valid = { ...options, caption:options.caption.trim() || defaults.caption, filename:options.filename.trim() || defaults.filename };
    try { localStorage.setItem(key, JSON.stringify(valid)); } catch { /* Current-session settings still apply. */ }
    setSaved(valid);
  }
  const invalid = !selected.length || (draft.periode === "dates" && (!draft.debut || !draft.fin || draft.debut > draft.fin));
  async function download(options, fromDialog) {
    if (locked.current) return;
    const items = chosen(options);
    if (!catalog.data || !items.length) { configure(); return; }
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const { periode, debut, fin, separateur, tendances } = options;
      const res = await axios.post("/api/powerbi/dashboard/export/csv",
        { items, periode:periode === "rapport" ? period : periode, debut, fin, separateur, tendances },
        { headers, responseType:"blob", timeout:120000 });
      const href = URL.createObjectURL(res.data);
      const anchor = document.createElement("a");
      anchor.href=href;
      anchor.download=filename(options.filename);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href),1000);
      if (fromDialog) { persist(options); close(); }
    } catch (error) {
      let detail;
      try { detail = JSON.parse(await error.response.data.text()).message; } catch { /* Connection or non-JSON error. */ }
      setMessage(detail || "Le téléchargement a échoué. Réessayez.");
    } finally { locked.current=false; setBusy(false); }
  }
  return <div className="kpi-export">
    <div className="kpi-export-actions">
      <button type="button" className="ui-button kpi-export-download" onClick={() => download(saved,false)} disabled={busy || catalog.isPending} title="Télécharger les indicateurs sélectionnés au format CSV">
        <Download size={16} aria-hidden="true"/>{busy ? "Préparation…" : saved.caption}</button>
      <button type="button" className="ui-button kpi-export-settings" ref={settingsButton} onClick={configure} disabled={busy}
        aria-haspopup="dialog" aria-label="Personnaliser l’export CSV" title="Personnaliser l’export CSV"><SlidersHorizontal size={16} aria-hidden="true"/></button>
    </div>
    {!open && message && <p role="alert" className="ui-error">{message}</p>}
    <dialog ref={dialog} className="kpi-export-dialog" aria-labelledby="csv-dialog-title" onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
      <form onSubmit={e => { e.preventDefault(); if (!invalid) download(draft,true); }}>
        <header><h2 id="csv-dialog-title">Personnaliser l’export CSV</h2>
          <button type="button" className="ui-icon-button" aria-label="Fermer" disabled={busy} onClick={close}><X size={19}/></button></header>
        <div className="kpi-export-body">
          <div className="kpi-export-heading"><h3>Indicateurs</h3><span aria-live="polite">{selected.length} sélectionné{selected.length > 1 ? "s" : ""}</span></div>
          {catalog.isPending && <p role="status">Chargement des indicateurs…</p>}
          {catalog.isError && <p role="alert">Le catalogue est indisponible. <button type="button" className="report-text-button" onClick={() => catalog.refetch()}>Réessayer</button></p>}
          {groups.length > 0 && <>
            <div className="kpi-export-shortcuts">
              <button type="button" onClick={() => change({items:groups.flatMap(g=>g.items.map(i=>i.id))})}>Tout sélectionner</button>
              <button type="button" onClick={() => change({items:groups.find(g=>g.id===section)?.items.map(i=>i.id) || []})}>Cette rubrique</button>
              <button type="button" onClick={() => change({items:[]})}>Effacer la sélection</button>
            </div>
            <div className="kpi-export-groups">{groups.map(g => {
              const ids = g.items.map(i=>i.id);
              const n = ids.filter(id=>selected.includes(id)).length;
              return <div key={g.id} className="kpi-export-group">
                <input type="checkbox" aria-label={"Tous les indicateurs · "+g.label} checked={n===ids.length}
                  ref={el => { if(el) el.indeterminate=n>0 && n<ids.length; }} onChange={e=>toggle(ids,e.target.checked)}/>
                <details><summary>{g.label}<span>{n} / {ids.length}</span></summary>
                  <div className="kpi-export-items">{g.items.map(i=><label key={i.id}><input type="checkbox" checked={selected.includes(i.id)}
                    onChange={e=>toggle([i.id],e.target.checked)}/>{i.label}</label>)}</div>
                </details></div>;
            })}</div>
          </>}
          <div className="kpi-export-fields">
            <label>Période des indicateurs CRM<select value={draft.periode} onChange={e=>change({periode:e.target.value})}>
              <option value="rapport">Période du tableau CRM</option><option value="tout">Toutes les dates</option><option value="7">7 derniers jours</option>
              <option value="30">30 derniers jours</option><option value="dates">Dates personnalisées</option></select></label>
            <label>Séparateur<select value={draft.separateur} onChange={e=>change({separateur:e.target.value})}>
              <option value=";">Point-virgule (Excel français)</option><option value=",">Virgule</option></select></label>
            {draft.periode==="dates" && <><label>Du<input type="date" required value={draft.debut} max={draft.fin || undefined} onChange={e=>change({debut:e.target.value})}/></label>
              <label>Au<input type="date" required value={draft.fin} min={draft.debut || undefined} onChange={e=>change({fin:e.target.value})}/></label></>}
          </div>
          {selected.some(id=>id.startsWith("satisfaction.")) && <p className="report-note">Les chiffres de satisfaction couvrent l’enquête AGILISS importée dans son intégralité.</p>}
          <label className="kpi-export-check"><input type="checkbox" checked={draft.tendances} onChange={e=>change({tendances:e.target.checked})}/>Inclure les points des mini-courbes</label>
          <details className="kpi-export-names"><summary>Nom du fichier et libellé du bouton</summary>
            <div className="kpi-export-fields"><label>Nom du fichier (.csv)<input value={draft.filename} maxLength={90} onChange={e=>change({filename:e.target.value})}/></label>
              <label>Libellé du bouton<input value={draft.caption} maxLength={40} onChange={e=>change({caption:e.target.value})}/></label></div></details>
          {message && <p role="alert" className="ui-error">{message}</p>}
        </div>
        <footer><button type="button" className="ui-button" disabled={invalid || busy} onClick={()=>{ persist(draft); close(); }}>Enregistrer mes choix</button>
          <button type="submit" className="ui-button ui-primary" disabled={invalid || busy}><Download size={16}/>{busy ? "Préparation…" : "Télécharger le CSV"}</button></footer>
      </form>
    </dialog>
  </div>;
}
