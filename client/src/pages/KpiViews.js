import React from "react";
import "./KpiViews.css";
import { Link } from "react-router-dom";
import { count, share, Panel, DataTable } from "../components/ReportCharts";
import { Columns, Distribution, duration, FunnelStages, Gauge, Horizontal, hours, SparkCard, Stacks, TimeChart } from "../components/KpiCharts";

function Home({d}) {
  return <>
    <div className="kpi-cards">
      <SparkCard title="Total prospects" value={d.n} rows={d.evolution} field="n"/>
      <SparkCard title="Prospects sans étape" value={d.sansEtape} rows={d.evolution} field="sansEtape"/>
      <SparkCard title="Prospects sans réponse" value={d.sansReponse} rows={d.evolution} field="sansReponse"/>
      <SparkCard title="Prospects avec rendez-vous" value={d.rdv} rows={d.evolution} field="rdv"/>
    </div>
    <div className="kpi-gauges">
      <Gauge title="Taux de prospects répondus" part={d.repondus} total={d.n} basis="prospects"/>
      <Gauge title="Taux de prospects gagnés" part={d.gagnes} total={d.n} basis="prospects"/>
      <Gauge title="Taux de prospects sans réponse" part={d.sansReponse} total={d.n} basis="prospects"/>
    </div>
    <div className="report-grid kpi-panels">
      <Panel title="Total prospects par titre de campagne"><Horizontal rows={d.campagnes}/></Panel>
      <Panel title="Total prospects par plateforme"><Distribution rows={d.plateformes} donut/></Panel>
      <Panel wide title="Évolution des prospects"><TimeChart rows={d.evolution} label="Prospects créés"/></Panel>
      <Panel wide title="Total prospects par étape" note="Chaque dossier figure une fois à son étape actuelle."><FunnelStages rows={d.etapes}/></Panel>
    </div>
  </>;
}

function Prospects({d}) {
  const won={keys:d.gagnes.map(r=>r.label),rows:[{label:"Gagnés",count:d.gagnes.reduce((a,r)=>a+r.count,0),values:d.gagnes.map(r=>r.count)}]};
  return <div className="report-grid kpi-panels">
    <Panel title="Part des prospects terminaux" note="Dossiers dont la qualification clôt le suivi commercial."><Distribution rows={d.terminaux}/></Panel>
    <Panel title="Prospects gagnés par étape"><Stacks matrix={won} caption="Prospects gagnés par étape"/></Panel>
    <Panel title="Total prospects par statut"><Distribution rows={d.statuts}/></Panel>
    <Panel title="Évolution des prospects par plateforme"><TimeChart matrix={d.evolution} label="Évolution par plateforme"/></Panel>
    <Panel wide title="Total prospects par étape"><Columns rows={d.etapes}/></Panel>
    <Panel title="Somme de la durée par étape" note="Heures cumulées des intervalles terminés dans la période. Les changements anciens dont seule la qualification est connue peuvent rester indéterminés."><Distribution rows={d.durees} format={hours}/></Panel>
    <Panel title="Total prospects par plateforme et statut"><Stacks matrix={d.plateformeStatut} normalized caption="Répartition des statuts par plateforme"/></Panel>
  </div>;
}

function Calls({d}) {
  return <>
    <div className="kpi-cards kpi-three">
      <SparkCard title="Total appels" value={d.n} rows={d.evolution} field="n"/>
      <SparkCard title="Appels manqués" value={d.manques} rows={d.evolution} field="manques"/>
      <SparkCard title="Durée moyenne des appels" format={duration} value={d.chronometres ? d.secondes/d.chronometres : null}
        rows={d.evolution} field="moyenne" note={count(d.chronometres)+" appels avec une durée mesurée"}/>
    </div>
    <div className="kpi-gauges">
      <Gauge title="Taux de réponse" part={d.repondus} total={d.n} basis="appels"/>
      <Gauge title="Taux d’appels manqués" part={d.manques} total={d.entrants} basis="appels entrants"/>
      <Gauge title="Taux de non-réponse" part={d.sansReponse} total={d.n} basis="appels"/>
    </div>
    <div className="report-grid kpi-panels">
      <Panel wide title="Évolution des appels"><TimeChart rows={d.evolution} label="Appels" smoothed/></Panel>
      <Panel title="Appels par statut"><Horizontal rows={d.statuts}/></Panel>
      <Panel title="Total appels par canal"><Distribution rows={d.canaux} donut/></Panel>
    </div>
  </>;
}

function Agents({d,personal}) {
  const distribution=key=>d.agents.map(a=>({label:a.label,count:a[key]})).sort((a,b)=>b.count-a.count);
  const rates=(numerator,denominator)=>d.agents.map(a=>({label:a.label,count:a[denominator] ? a[numerator]/a[denominator] : null}))
    .sort((a,b)=>(b.count??-1)-(a.count??-1));
  return <>
    <p className="report-note kpi-scope">{personal ? "Vos appels et votre portefeuille." : "Activité par agent. Les dossiers et appels sans affectation figurent sous « Non attribué »."}</p>
    <div className="report-grid kpi-panels">
      <Panel title="Total appels par agent"><Distribution rows={distribution("appels")}/></Panel>
      <Panel title="Total prospects par agent"><Distribution rows={distribution("prospects")}/></Panel>
      <Panel wide title="Prospects ouverts par statut et par agent" note="Dossiers non terminaux dont la conversation est ouverte ou en attente."><Stacks matrix={d.ouverts} caption="Dossiers ouverts par agent et par statut"/></Panel>
      <Panel title="Taux de gain par agent"><Horizontal rows={rates("gagnes","prospects")} rate/></Panel>
      <Panel title="Taux d’appels manqués par agent"><Horizontal rows={rates("manques","entrants")} rate/></Panel>
      <Panel wide title="Synthèse par agent"><DataTable caption="Synthèse des appels par agent"
        headings={["Agent","Total appels","Appels répondus","Taux de réponse (appels)","Durée moyenne des appels"]}
        rows={d.agents.map(a=>[a.label,count(a.appels),count(a.repondus),share(a.repondus,a.appels),duration(a.chronometres ? a.secondes/a.chronometres : null)])}/></Panel>
    </div>
  </>;
}

export default function KpiViews({page,data,personal}) {
  return <div className="kpi-page">
    {page==="prospects" ? <Prospects d={data}/> : page==="appels" ? <Calls d={data}/> : page==="agents" ? <Agents d={data} personal={personal}/> : <Home d={data}/>}
    <details className="kpi-method"><summary>Comment ces indicateurs sont-ils calculés ?</summary>
      <p>La période sélectionne les dossiers par date de création, les appels par date d’appel et les durées par date de sortie de l’étape, à l’heure de Tunis. Le statut et l’étape d’un dossier sont ceux de la dernière lecture.</p>
      <p>« Sans étape » désigne un dossier dont l’étape n’a pas été renseignée. Un dossier compte comme répondu à partir d’un message d’agent ou d’un appel décroché. L’import historique compte aussi les dossiers déjà qualifiés sans historique de messages. Un prospect gagné porte une qualification du groupe « Gagné ».</p>
      <p>Un appel entrant occupé ou sans réponse compte comme manqué. Le taux de non-réponse utilise le statut « Sans réponse » sur tous les appels. La durée moyenne utilise seulement les appels chronométrés. Le tiret signale une moyenne ou un taux sans données suffisantes.</p>
    </details>
    {page==="accueil" && <Link className="report-text-link" to="?rapport=satisfaction">Consulter l’enquête de satisfaction →</Link>}
  </div>;
}
