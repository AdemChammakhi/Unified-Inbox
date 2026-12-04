import React from "react";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ChartNoAxesCombined, MessageSquareHeart } from "lucide-react";
import DashboardLayout from "../components/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import "./Reports.css";

const number = new Intl.NumberFormat("fr-FR");
const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat("fr-FR", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const choices = [
  { id: "commercial", label: "Activité commerciale", icon: ChartNoAxesCombined },
  { id: "satisfaction", label: "Satisfaction client", icon: MessageSquareHeart },
];

function Snapshot({ type, data }) {
  const sales = type === "commercial";
  const period = sales && data.periode;
  const metrics = sales ? [
    ["Prospects", number.format(data.total)],
    ["En attente de réponse", number.format(data.attente)],
    ["En attente depuis plus de 6 h", number.format(data.plusDeSixHeures)],
  ] : [
    ["Clients joints", number.format(data.reached) + " / " + number.format(data.base)],
    ["Avis exprimés", number.format(data.rated)],
    ["Satisfaction", data.rated ? percent.format(data.positive / data.rated) : "—"],
  ];
  const rows = sales ? data.plateformes : data.entonnoir;
  const maximum = Math.max(1, ...rows.map((row) => row.effectif));
  return (
    <section className="bi-snapshot" aria-labelledby="bi-snapshot-title">
      <div>
        <h2 id="bi-snapshot-title">Aperçu des données fournies</h2>
        <p>{sales
          ? "Du " + shortDate.format(new Date(period.debut)) + " au " + shortDate.format(new Date(period.fin)) + ". Attente mesurée le " + period.derniereActivite + "."
          : "Enquête AGILISS. Le taux de satisfaction se calcule sur les clients ayant exprimé un avis."}</p>
      </div>
      <dl className="bi-metrics">{metrics.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}</dl>
      <table className="bi-breakdown">
        <caption>{sales ? "Origine des prospects" : "Participation à l’enquête"}</caption>
        <thead><tr><th scope="col">{sales ? "Canal" : "Étape"}</th><th scope="col">Effectif</th></tr></thead>
        <tbody>{rows.map(({ libelle, effectif }) => (
          <tr key={libelle}><th scope="row">{libelle}</th><td>
            <span className="bi-bar" aria-hidden="true"><i style={{ width: (100 * effectif / maximum) + "%" }} /></span>
            <span>{number.format(effectif)}</span>
          </td></tr>
        ))}</tbody>
      </table>
      <p className="bi-status">Le rapport interactif apparaîtra ici après sa publication dans l’espace Power BI de MedTours.</p>
    </section>
  );
}

export default function Reports() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const active = choices.find((option) => option.id === params.get("rapport")) || choices[0];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["powerbi", user.id || user._id || user.email, user.role],
    queryFn: ({ signal }) => axios.get("/api/powerbi/reports", {
      signal, headers: { Authorization: "Bearer " + user.token },
    }).then((response) => response.data),
    staleTime: 60000,
  });
  const links = data?.reports[active.id];
  return (
    <DashboardLayout>
      <div className="bi-page">
        <header className="bi-heading"><h1>Rapports Power BI</h1>
          {links && <a className="bi-open" href={links.open} target="_blank" rel="noreferrer">Ouvrir dans Power BI <ArrowUpRight size={16} /></a>}
        </header>
        <nav className="bi-views" aria-label="Choisir un rapport">
          {choices.map(({ id, label, icon: Icon }) => (
            <Link key={id} to={"?rapport=" + id} aria-current={id === active.id ? "page" : undefined}>
              <Icon size={17} aria-hidden="true" />{label}
            </Link>
          ))}
        </nav>
        {isPending && <p role="status">Chargement des rapports…</p>}
        {isError && <p role="alert">Les rapports sont indisponibles. <button type="button" onClick={() => refetch()}>Réessayer</button></p>}
        {data && (links
          ? <section className="bi-reader"><h2>{active.label}</h2>
              <iframe key={links.embed} title={active.label + " — Power BI"} src={links.embed} loading="lazy" allowFullScreen />
              <p>Connectez-vous avec le compte Microsoft qui dispose d’un accès au rapport.</p>
            </section>
          : data.preview[active.id]
            ? <Snapshot type={active.id} data={data.preview[active.id]} />
            : <p role="status">Le rapport « {active.label} » sera disponible ici après sa connexion à l’espace Power BI de MedTours.</p>)}
      </div>
    </DashboardLayout>
  );
}
