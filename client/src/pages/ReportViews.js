import React from "react";
import { Link } from "react-router-dom";
import { Bars, count, DataTable, Heatmap, Metrics, Panel, periodLabel, share, Trend } from "../components/ReportCharts";

const grid = (children) => <div className="report-grid">{children}</div>;

export function SalesView({ view, data }) {
  const t = data.totals;
  if (view === "commercial") return <>
    <Metrics items={[["Prospects", count(t.prospects), "conversations et appels"], ["À attribuer", count(t.unassigned), share(t.unassigned,t.prospects) + " du portefeuille"],
      ["Prospects chauds", count(t.hot), "maturité actuelle"], ["En attente de réponse", count(t.waiting), "dernier message écrit par le prospect"]]} />
    {grid(<>
      <Panel title="Évolution des premiers contacts" note={data.days ? "Entrées par jour sur la période choisie." : "Entrées par mois sur les douze derniers mois."}><Trend rows={data.trend} /></Panel>
      <Panel title="Origine des prospects" note="Un dossier correspond à une conversation sur un canal."><Bars rows={data.platforms} total={t.prospects} /></Panel>
      <Panel wide title="Quand les prospects prennent contact" note="Nombre de premiers contacts par tranche de deux heures, à l’heure de Tunis."><Heatmap rows={data.hours} /></Panel>
    </>)}
  </>;
  if (view === "pipeline") return <>
    <Metrics items={[["Prospects", count(t.prospects)], ["Avec une campagne", count(t.campaignLeads)], ["Demande renseignée", count(t.productKnown)], ["Frein renseigné", count(t.blockerKnown)]]} />
    {grid(<>
      <Panel title="Étapes du pipeline" note="Étape actuelle des dossiers de la sélection."><Bars rows={data.stages} /></Panel>
      <Panel title="Maturité des prospects"><Bars rows={data.maturity} total={t.prospects} accent /></Panel>
      <Panel wide title="Campagnes d’acquisition" note="Jusqu’à douze campagnes classées par volume. La part chaude est calculée dans chaque campagne.">
        <DataTable caption="Campagnes d’acquisition" headings={["Campagne","Prospects","Chauds","Part chaude"]} rows={data.campaigns.map(r => [r.label,count(r.count),count(r.hot),share(r.hot,r.count)])} /></Panel>
      <Panel title="Produits demandés" note="Dossiers dont la typologie est renseignée."><Bars rows={data.products} total={t.productKnown} /></Panel>
      <Panel title="Freins déclarés" note="Motif saisi dans la fiche du prospect."><Bars rows={data.blockers} total={t.blockerKnown} accent /></Panel>
    </>)}
  </>;
  if (view === "equipe") return <>
    <Metrics items={[["Prospects attribués",count(t.prospects-t.unassigned)],["À attribuer",count(t.unassigned)],["Part attribuée",share(t.prospects-t.unassigned,t.prospects)]]} />
    <Panel wide title="Portefeuille par commercial" note="Le CRM retient le responsable actuel du dossier ou, selon le canal, le dernier commercial identifié.">
      <DataTable caption="Charge commerciale" headings={["Commercial","Prospects","Chauds","En attente"]} rows={(data.team || []).map(r=>[r.label,count(r.count),count(r.hot),count(r.waiting)])} /></Panel>
  </>;
  return <>
    <Metrics items={[["En attente",count(t.waiting),"le prospect a écrit en dernier"],["Attente de plus de 6 h",count(t.overSix),"parmi les conversations en attente"],
      ["Jamais répondu",count(t.neverAnswered),"aucun message sortant enregistré"],["Taux sans réponse",share(t.neverAnswered,t.eligible),count(t.eligible) + " conversations avec message entrant"]]} />
    {grid(<>
      <Panel title="Ancienneté du dernier message" note="Temps écoulé depuis le dernier message entrant des prospects en attente."><Bars rows={data.waitingTimes} accent /></Panel>
      <Panel title="Échanges enregistrés" note="Nombre de messages sur l’ensemble des dossiers sélectionnés."><Bars rows={[{label:"Messages reçus",count:t.received},{label:"Messages envoyés",count:t.sent}]} /></Panel>
      <Panel wide title="Couverture des réponses par canal" note="Les taux portent sur les conversations avec au moins un message entrant. Les appels téléphoniques sont exclus.">
        <DataTable caption="Réponses par canal" headings={["Canal","Avec message entrant","En attente","Jamais répondu","Taux sans réponse"]}
          rows={data.platforms.filter(p=>p.eligible>0).map(r=>[r.label,count(r.eligible),count(r.waiting),count(r.neverAnswered),share(r.neverAnswered,r.eligible)])} /></Panel>
    </>)}
  </>;
}

export function AgendaView({ data, personal }) {
  const laterWeek = data.next7DaysCount - data.todayCount;
  const afterWeek = data.upcomingCount - data.next7DaysCount;
  return <>
    <Metrics items={[["À venir",count(data.upcomingCount)],["Restants aujourd’hui",count(data.todayCount)],["Dans les 7 prochains jours",count(data.next7DaysCount)],["Dates passées",count(data.pastCount)]]} />
    {grid(<>
      <Panel title="Répartition des rendez-vous à venir" note="Chaque rendez-vous est compté dans une seule tranche.">
        <Bars rows={[{label:"Aujourd’hui",count:data.todayCount},{label:"Après aujourd’hui, jusqu’à 7 jours",count:laterWeek},{label:"Au-delà de 7 jours",count:afterWeek}]} accent /></Panel>
      <Panel title={personal ? "Mon agenda" : "Agenda de l’équipe"} note={personal ? "Vous consultez les rendez-vous rattachés à vos dossiers." : "Vous consultez les rendez-vous des dossiers de l’équipe."}>
        <div className="report-agenda-total"><strong>{count(data.total)}</strong><span>rendez-vous avec une date enregistrée</span></div>
        <Link className="report-text-link" to="/agenda">Consulter les rendez-vous →</Link></Panel>
    </>)}
  </>;
}

export function SurveyView({ view, data: s }) {
  if (view === "motifs") return <>
    <Metrics items={[["Avis négatifs",count(s.unhappy)],["Avis positifs",count(s.positive)],["Avis exprimés",count(s.rated)]]} />
    {grid(<>
      <Panel title="Satisfaction par produit" note="Les produits sont relevés dans les commentaires. Un avis peut citer plusieurs produits.">
        <DataTable caption="Avis par produit" headings={["Produit","Avis","Positifs","Satisfaction"]} rows={s.products.map(r=>[r.label,count(r.count),count(r.positive),share(r.positive,r.count)])} /></Panel>
      <Panel title="Motifs des avis négatifs" note="Catégories issues de l’analyse des commentaires."><Bars rows={s.causes} total={s.unhappy} accent /></Panel>
    </>)}
  </>;
  if (view === "suivi") return <>
    <Metrics items={[["Clients satisfaits",count(s.positive)],...s.priorities.map(r=>[r.label,count(r.count)])]} />
    {grid(<>
      <Panel title="Suite donnée après l’enquête" note="Statut consigné pour les clients satisfaits et très satisfaits."><Bars rows={s.outcomes} total={s.positive} /></Panel>
      <Panel title="Priorités de relance" note="Clients retenus dans la feuille de relance de l’enquête."><Bars rows={s.priorities} accent /></Panel>
    </>)}
  </>;
  return <>
    <Metrics items={[["Satisfaction",share(s.positive,s.rated),count(s.positive)+" avis positifs sur "+count(s.rated)],["Clients joints",count(s.reached),"sur "+count(s.base)+" en base"],
      ["Couverture",share(s.reached,s.base),"clients joints / clients en base"],["Très satisfaits",share(s.very,s.rated),count(s.very)+" sur "+count(s.rated)+" avis"]]} />
    {grid(<>
      <Panel title="Réponses des clients joints" note="Chaque client joint figure dans une seule catégorie."><Bars rows={[
        {label:"Très satisfait",count:s.very},{label:"Satisfait",count:s.satisfied},{label:"Insatisfait",count:s.unhappy},
        {label:"Refus de participer",count:s.refused},{label:"Ne connaît pas MedTours",count:s.unknown}]} /></Panel>
      <Panel title="D’où vient ce taux ?">
        <p>Le classeur <strong className="report-filename">MedTours_satisfaction_analysis.xlsx</strong> présente l’enquête téléphonique AGILISS. Les feuilles « By agent » et « KPIs » donnent les effectifs et le taux de référence.</p>
        <p className="report-formula"><strong>{count(s.very)} très satisfaits + {count(s.satisfied)} satisfaits</strong><span>sur {count(s.rated)} avis exprimés, soit {share(s.positive,s.rated)}.</span></p>
        <p>Les {count(s.refused)} refus et les {count(s.unknown)} personnes qui déclarent ne pas connaître l’agence comptent parmi les clients joints. Le taux évolue lors de l’import d’une nouvelle enquête.</p></Panel>
      {s.team && <Panel wide title="Couverture de l’enquête par commercial" note="L’effectif d’avis accompagne chaque taux. Une petite base rend la comparaison moins précise.">
        <DataTable caption="Couverture par portefeuille" headings={["Commercial","Clients en base","Joints","Avis","Satisfaction"]}
          rows={s.team.map(r=>[r.label,count(r.base),count(r.reached),count(r.rated),share(r.positive,r.rated)])} /></Panel>}
    </>)}
  </>;
}

export function ArchiveView({ data: a }) {
  return <>
    <Metrics items={[["Prospects de l’export",count(a.total)],["En attente",count(a.waiting)],["Non attribués",count(a.unassigned)]]} />
    {grid(<>
      <Panel title="Arrivées par jour" note={periodLabel(a.period.debut)+" – "+periodLabel(a.period.fin)+" "+a.period.fin.slice(0,4)}><Trend rows={a.trend} /></Panel>
      <Panel title="Plateformes d’origine"><Bars rows={a.platforms} total={a.total} /></Panel>
      <Panel title="Étapes commerciales"><Bars rows={a.stages} /></Panel>
      <Panel title="Délais d’attente" note={"Situation au "+a.period.derniereActivite+"."}><Bars rows={a.waits} accent /></Panel>
      <Panel title="Campagnes de l’export"><DataTable caption="Campagnes de référence" headings={["Campagne","Prospects","Part chaude"]}
        rows={a.campaigns.map(r=>[r.label,count(r.count),share(r.share,1)])} /></Panel>
      <Panel title="Demandes renseignées"><Bars rows={a.products} /></Panel>
    </>)}
  </>;
}
