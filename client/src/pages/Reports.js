import React from "react";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Archive, ArrowUpRight, CalendarClock, ChartNoAxesCombined, MessageSquareHeart, RefreshCw } from "lucide-react";
import DashboardLayout from "../components/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import { appointmentsUrl } from "../utils/appointments";
import { AgendaView, ArchiveView, SalesView, SurveyView } from "./ReportViews";
import KpiViews from "./KpiViews";
import KpiExport from "../components/KpiExport";
import "./Reports.css";

const groups = [
  { title: "Tableau de bord", icon: ChartNoAxesCombined, views: [
    { id: "accueil", name: "Accueil", source: "indicateurs" },
    { id: "prospects", name: "Prospects", source: "indicateurs" },
    { id: "appels", name: "Appels", source: "indicateurs" },
    { id: "agents", name: "Agents", source: "indicateurs" },
  ] },
  { title: "Commercial", icon: ChartNoAxesCombined, views: [
    { id: "commercial", name: "Acquisition", source: "commercial" },
    { id: "pipeline", name: "Pipeline et campagnes", source: "commercial" },
    { id: "equipe", name: "Charge de l’équipe", source: "commercial", team: true },
  ] },
  { title: "Opérations", icon: CalendarClock, views: [
    { id: "reponses", name: "Délais de réponse", source: "commercial" },
    { id: "agenda", name: "Rendez-vous", source: "agenda" },
  ] },
  { title: "Satisfaction client", icon: MessageSquareHeart, views: [
    { id: "satisfaction", name: "Résultats de l’enquête", source: "satisfaction" },
    { id: "motifs", name: "Produits et motifs", source: "satisfaction" },
    { id: "suivi", name: "Suivi après enquête", source: "satisfaction" },
  ] },
  { title: "Archives", icon: Archive, views: [{ id: "archives", name: "Export commercial de référence", source: "archives" }] },
];
const channels = [["","Tous les canaux"],["facebook","Facebook"],["whatsapp","WhatsApp"],["email","E-mail"],["instagram","Instagram"],["telephone","Téléphone"]];
const clock = new Intl.DateTimeFormat("fr-FR", { timeZone:"Africa/Tunis", day:"numeric", month:"long", hour:"2-digit",minute:"2-digit" });

// Stable PBIR page names preserve the selected view when switching readers.
const powerBiPages = {
  accueil: "9ea30f28b45dc49e5ac3",
  prospects: "4ccc88436cd94b954def",
  appels: "f94638bbf81d0b6f0a4f",
  agents: "0eedba23b921d9cc52f7",
  commercial: "09684fefd70111415064",
  pipeline: "1e954d53c83d7360d73e",
  equipe: "1cc1c2f568819ee0bc00",
  reponses: "7c3f494cd2cc6158aeec",
  archives: "6cc73c7e7bafb35b53f2",
  satisfaction: "53d42277270dfbc8d2f6",
  motifs: "92ed2ac198dbafcddd97",
  suivi: "1c7365098a245792a66e",
};

function PrivateReport({ report, page, source, user, back }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey:["powerbi",user._id || user.id || user.email,user.role],
    queryFn:({signal})=>axios.get("/api/powerbi/reports",{signal,headers:{Authorization:"Bearer "+user.token}}).then(r=>r.data),
    staleTime:60000,
  });
  const key=source==="satisfaction" ? "satisfaction" : "commercial";
  const links=data?.reports[key];
  const pageName=powerBiPages[page];
  const embed=links && new URL(links.embed);
  if (embed && pageName) embed.searchParams.set("pageName",pageName);
  return <section className="report-private" aria-label="Version Power BI">
    <div className="report-private-head"><Link className="report-text-link" to={back}>← Revenir au rapport CRM</Link>
      {links && <a className="report-text-link" href={links.open+(pageName ? "/"+pageName : "")} target="_blank" rel="noreferrer">Ouvrir dans Power BI <ArrowUpRight size={15}/></a>}</div>
    {links && <><iframe title={report+" — Power BI"} src={embed.href} allowFullScreen/>
      <p className="report-note">Le lecteur privé utilise le compte Microsoft autorisé à consulter ce rapport.</p></>}
    {isPending && <p role="status">Chargement du lecteur Power BI…</p>}
    {isError && <p role="alert">Le lecteur est indisponible. <button type="button" className="report-text-button" onClick={()=>refetch()}>Réessayer</button></p>}
    {data && !links && <p>Le rapport Power BI n’est pas configuré pour cette rubrique.</p>}
  </section>;
}

export default function Reports() {
  const {user}=useAuth();
  const [params,setParams]=useSearchParams();
  const leadership=user.role==="admin" || user.role==="manager";
  const available=(view)=>!view.team || leadership;
  const requested=params.get("rapport")==="leads" ? "prospects" : params.get("rapport");
  const active=groups.flatMap(g=>g.views).find(v=>v.id===requested && available(v)) || groups[0].views[0];
  const group=groups.find(g=>g.views.includes(active));
  const kpi=active.source==="indicateurs", live=active.source==="commercial", agenda=active.source==="agenda";
  const period=["7","30"].includes(params.get("periode")) ? params.get("periode") : "tout";
  const channel=channels.some(([id])=>id===params.get("canal")) ? params.get("canal") : "";
  const canOpenPowerBI=leadership && !agenda;
  const privateMode=canOpenPowerBI && params.get("lecteur")==="powerbi";
  function destination(view, privateReader=false) {
    const next=new URLSearchParams({rapport:view.id});
    if (view.source==="commercial" || view.source==="indicateurs") {
      if (period!=="tout") next.set("periode",period);
      if (view.source==="commercial" && channel) next.set("canal",channel);
    }
    if (privateReader) next.set("lecteur","powerbi");
    return "?"+next.toString();
  }
  function filter(key,value) {
    const next=new URLSearchParams(params);
    if (!value || value==="tout") next.delete(key); else next.set(key,value);
    setParams(next,{replace:true});
  }
  const query=useQuery({
    queryKey:["report-dashboard",user._id || user.id || user.email,user.role,active.source,kpi ? active.id : "",live || kpi ? period : "",live ? channel : ""],
    queryFn:({signal})=>{
      const endpoint=agenda ? appointmentsUrl({countsOnly:1}) : "/api/powerbi/dashboard/"+active.source;
      return axios.get(endpoint,{signal,headers:{Authorization:"Bearer "+user.token},params:kpi ? {page:active.id,periode:period} : live ? {periode:period,canal:channel} : undefined}).then(r=>r.data);
    },
    enabled:!privateMode, staleTime:60000, refetchInterval:kpi || live || agenda ? 60000 : false, retry:1,
  });
  const source=kpi ? "CRM · Dossiers et journal d’appels" : live ? "CRM · Premiers contacts" : agenda ? (user.role==="marketing" ? "CRM · Mon agenda" : "CRM · Agenda de l’équipe")
    : active.source==="satisfaction" ? "AGILISS · Enquête téléphonique importée" : "Export commercial archivé";
  return <DashboardLayout><div className="reports-page">
    <header className="report-page-head"><h1>Rapports de l’agence</h1>
      <div className="report-head-actions">
        {(kpi || active.source==="satisfaction") && <KpiExport key={[user._id || user.id || user.email,user.role,active.source].join("/")}
          user={user} page={active.id} survey={active.source==="satisfaction"} period={period}
          requestOpen={params.get("export")==="csv"} clearRequest={()=>filter("export","")}/>}
        {canOpenPowerBI && !privateMode && <Link className="report-power-link" to={destination(active,true)}>Version Power BI <ArrowUpRight size={15}/></Link>}
      </div>
    </header>
    <nav className="report-sections" aria-label="Rubriques des rapports">{groups.map(g=>
      <Link key={g.title} to={destination(g.views[0])} aria-current={g===group ? "true" : undefined}><g.icon size={17} aria-hidden="true"/>{g.title}</Link>)}</nav>
    {group.views.length>1 && <nav className="report-subviews" aria-label={"Vues · "+group.title}>{group.views.filter(available).map(v=>
      <Link key={v.id} to={destination(v)} aria-current={v===active ? "page" : undefined}>{v.name}</Link>)}</nav>}
    {privateMode ? <PrivateReport report={active.source==="satisfaction" ? "Satisfaction client" : "Activité commerciale"} page={active.id} source={active.source} user={user} back={destination(active)}/> :
    <>
      <div className="report-view-head"><div><h2>{active.name}</h2><p className="report-meta">{source}
        {(kpi || live) && query.data?.actualiseLe && <span> · Lecture du {clock.format(new Date(query.data.actualiseLe))} à Tunis</span>}</p></div>
        {(kpi || live || agenda) && <button type="button" className="report-refresh" onClick={()=>query.refetch()} disabled={query.isFetching} aria-label="Actualiser les données">
          <RefreshCw size={15} aria-hidden="true"/><span>Actualiser</span></button>}</div>
      {(kpi || live) && <div className="report-filters"><label>{kpi ? "Période" : "Premier contact"}<select value={period} onChange={e=>filter("periode",e.target.value)}>
        <option value="tout">Toutes les dates</option><option value="7">7 derniers jours</option><option value="30">30 derniers jours</option></select></label>
        {live && <label>Canal<select value={channel} onChange={e=>filter("canal",e.target.value)}>{channels.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}</div>}
      {query.isPending && <p className="report-state" role="status">Chargement des indicateurs…</p>}
      {query.isError && <p className="report-state" role="alert">{query.error?.response?.data?.message || "Les données sont momentanément indisponibles."} <button type="button" className="report-text-button" onClick={()=>query.refetch()}>Réessayer</button></p>}
      {query.data && (kpi ? <KpiViews page={active.id} data={query.data} personal={user.role==="marketing"}/> : live ? <SalesView view={active.id} data={query.data}/> : agenda ? <AgendaView data={query.data} personal={user.role==="marketing"}/>
        : active.source==="satisfaction" ? <SurveyView view={active.id} data={query.data}/> : <ArchiveView data={query.data}/>)}
    </>}
  </div></DashboardLayout>;
}
