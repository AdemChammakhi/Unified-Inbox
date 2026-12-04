import React from "react";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Archive, ArrowUpRight, CalendarClock, ChartNoAxesCombined, MessageSquareHeart, RefreshCw } from "lucide-react";
import DashboardLayout from "../components/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import { appointmentsUrl } from "../utils/appointments";
import { AgendaView, ArchiveView, SalesView, SurveyView } from "./ReportViews";
import "./Reports.css";

const groups = [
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

function PrivateReport({ report, source, user, back }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey:["powerbi",user._id || user.id || user.email,user.role],
    queryFn:({signal})=>axios.get("/api/powerbi/reports",{signal,headers:{Authorization:"Bearer "+user.token}}).then(r=>r.data),
    staleTime:60000,
  });
  const key=source==="satisfaction" ? "satisfaction" : "commercial";
  const links=data?.reports[key];
  return <section className="report-private" aria-label="Version Power BI">
    <div className="report-private-head"><Link className="report-text-link" to={back}>← Revenir au rapport CRM</Link>
      {links && <a className="report-text-link" href={links.open} target="_blank" rel="noreferrer">Ouvrir dans Power BI <ArrowUpRight size={15}/></a>}</div>
    {links && <><iframe title={report+" — Power BI"} src={links.embed} allowFullScreen/>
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
  const active=groups.flatMap(g=>g.views).find(v=>v.id===params.get("rapport") && available(v)) || groups[0].views[0];
  const group=groups.find(g=>g.views.includes(active));
  const live=active.source==="commercial", agenda=active.source==="agenda";
  const period=["7","30"].includes(params.get("periode")) ? params.get("periode") : "tout";
  const channel=channels.some(([id])=>id===params.get("canal")) ? params.get("canal") : "";
  const canOpenPowerBI=leadership && !agenda;
  const privateMode=canOpenPowerBI && params.get("lecteur")==="powerbi";
  function destination(view, privateReader=false) {
    const next=new URLSearchParams({rapport:view.id});
    if (view.source==="commercial") {
      if (period!=="tout") next.set("periode",period);
      if (channel) next.set("canal",channel);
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
    queryKey:["report-dashboard",user._id || user.id || user.email,user.role,active.source,live ? period : "",live ? channel : ""],
    queryFn:({signal})=>{
      const endpoint=agenda ? appointmentsUrl({countsOnly:1}) : "/api/powerbi/dashboard/"+active.source;
      return axios.get(endpoint,{signal,headers:{Authorization:"Bearer "+user.token},params:live ? {periode:period,canal:channel} : undefined}).then(r=>r.data);
    },
    enabled:!privateMode, staleTime:60000, refetchInterval:live || agenda ? 60000 : false, retry:1,
  });
  const source=live ? "CRM · Premiers contacts" : agenda ? (user.role==="marketing" ? "CRM · Mon agenda" : "CRM · Agenda de l’équipe")
    : active.source==="satisfaction" ? "AGILISS · Enquête téléphonique importée" : "Export commercial archivé";
  return <DashboardLayout><div className="reports-page">
    <header className="report-page-head"><h1>Rapports de l’agence</h1>
      {canOpenPowerBI && !privateMode && <Link className="report-power-link" to={destination(active,true)}>Version Power BI <ArrowUpRight size={15}/></Link>}
    </header>
    <nav className="report-sections" aria-label="Rubriques des rapports">{groups.map(g=>
      <Link key={g.title} to={destination(g.views[0])} aria-current={g===group ? "true" : undefined}><g.icon size={17} aria-hidden="true"/>{g.title}</Link>)}</nav>
    {group.views.length>1 && <nav className="report-subviews" aria-label={"Vues · "+group.title}>{group.views.filter(available).map(v=>
      <Link key={v.id} to={destination(v)} aria-current={v===active ? "page" : undefined}>{v.name}</Link>)}</nav>}
    {privateMode ? <PrivateReport report={active.source==="satisfaction" ? "Satisfaction client" : "Activité commerciale"} source={active.source} user={user} back={destination(active)}/> :
    <>
      <div className="report-view-head"><div><h2>{active.name}</h2><p className="report-meta">{source}
        {live && query.data?.actualiseLe && <span> · Lecture du {clock.format(new Date(query.data.actualiseLe))} à Tunis</span>}</p></div>
        {(live || agenda) && <button type="button" className="report-refresh" onClick={()=>query.refetch()} disabled={query.isFetching} aria-label="Actualiser les données">
          <RefreshCw size={15} aria-hidden="true"/><span>Actualiser</span></button>}</div>
      {live && <div className="report-filters"><label>Premier contact<select value={period} onChange={e=>filter("periode",e.target.value)}>
        <option value="tout">Toutes les dates</option><option value="7">7 derniers jours</option><option value="30">30 derniers jours</option></select></label>
        <label>Canal<select value={channel} onChange={e=>filter("canal",e.target.value)}>{channels.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label></div>}
      {query.isPending && <p className="report-state" role="status">Chargement des indicateurs…</p>}
      {query.isError && <p className="report-state" role="alert">{query.error?.response?.data?.message || "Les données sont momentanément indisponibles."} <button type="button" className="report-text-button" onClick={()=>query.refetch()}>Réessayer</button></p>}
      {query.data && (live ? <SalesView view={active.id} data={query.data}/> : agenda ? <AgendaView data={query.data} personal={user.role==="marketing"}/>
        : active.source==="satisfaction" ? <SurveyView view={active.id} data={query.data}/> : <ArchiveView data={query.data}/>)}
    </>}
  </div></DashboardLayout>;
}
