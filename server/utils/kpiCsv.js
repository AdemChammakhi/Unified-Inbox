"use strict";

const { csvCell } = require("./csv");
const { kpiDashboard } = require("./kpiDashboard");

const titles = { accueil:"Accueil", prospects:"Prospects", appels:"Appels", agents:"Agents", satisfaction:"Satisfaction client" };
const percent = (part, base) => base ? 100 * part / base : null;
const average = (sum, base) => base ? sum / base : null;
const value = (number, unit = "nombre", group = "", segment = "", period = "", series = "Indicateur") =>
  ({ number, unit, group, segment, period, series });

function scalar(field, unit = "nombre", trend) {
  const read = typeof field === "function" ? field : data => data[field];
  return (data, trends) => {
    const rows = [value(read(data), unit)];
    if (trends && trend) rows.push(...data.evolution.map(p => value(p[trend], unit, "", "", p.label, "Tendance")));
    return rows;
  };
}
const rate = (part, base) => scalar(d => percent(d[part], d[base]), "%");
const breakdown = (field, unit = "nombre") => d => d[field].map(r => value(r.count, unit, r.label));
const timeline = d => d.evolution.map(r => value(r.n, "nombre", "", "", r.label));
function cross(field, mode) {
  return d => d[field].rows.flatMap(r => d[field].keys.flatMap((key, i) => {
    const n = r.values[i];
    if (mode === "date") return [value(n, "nombre", key, "", r.label)];
    const rows = [value(n, "nombre", r.label, key)];
    if (mode === "part") rows.push(value(percent(n, r.count), "%", r.label, key));
    return rows;
  }));
}
const perAgent = (read, unit = "nombre") => d => d.agents.map(a => value(read(a), unit, a.label));

// Each entry corresponds to a selectable visual. Counts and percentages keep their units.
const definitions = {
  accueil: [
    ["total","Total prospects",scalar("n","nombre","n")],
    ["sans-etape","Prospects sans étape",scalar("sansEtape","nombre","sansEtape")],
    ["sans-reponse","Prospects sans réponse",scalar("sansReponse","nombre","sansReponse")],
    ["rdv","Prospects avec rendez-vous",scalar("rdv","nombre","rdv")],
    ["taux-reponse","Taux de prospects répondus",rate("repondus","n")],
    ["taux-gain","Taux de prospects gagnés",rate("gagnes","n")],
    ["taux-sans-reponse","Taux de prospects sans réponse",rate("sansReponse","n")],
    ["campagnes","Total prospects par titre de campagne",breakdown("campagnes")],
    ["plateformes","Total prospects par plateforme",breakdown("plateformes")],
    ["evolution","Évolution des prospects",timeline],
    ["etapes","Total prospects par étape",breakdown("etapes")],
  ],
  prospects: [
    ["terminaux","Part des prospects terminaux", d => {
      const total = d.terminaux.reduce((sum,r) => sum + r.count, 0);
      return d.terminaux.flatMap(r => [value(r.count,"nombre",r.label), value(percent(r.count,total),"%",r.label)]);
    }],
    ["gagnes","Prospects gagnés par étape",breakdown("gagnes")],
    ["statuts","Total prospects par statut",breakdown("statuts")],
    ["evolution","Évolution des prospects par plateforme",cross("evolution","date")],
    ["etapes","Total prospects par étape",breakdown("etapes")],
    ["durees","Somme de la durée par étape",breakdown("durees","h")],
    ["plateforme-statut","Total prospects par plateforme et statut",cross("plateformeStatut","part")],
  ],
  appels: [
    ["total","Total appels",scalar("n","nombre","n")],
    ["manques","Appels manqués",scalar("manques","nombre","manques")],
    ["duree","Durée moyenne des appels",scalar(d => average(d.secondes,d.chronometres),"s","moyenne")],
    ["taux-reponse","Taux de réponse",rate("repondus","n")],
    ["taux-manques","Taux d’appels manqués",rate("manques","entrants")],
    ["taux-non-reponse","Taux de non-réponse",rate("sansReponse","n")],
    ["evolution","Évolution des appels",timeline],
    ["statuts","Appels par statut",breakdown("statuts")],
    ["canaux","Total appels par canal",breakdown("canaux")],
  ],
  agents: [
    ["appels","Total appels par agent",perAgent(a => a.appels)],
    ["prospects","Total prospects par agent",perAgent(a => a.prospects)],
    ["ouverts","Prospects ouverts par statut et par agent",cross("ouverts")],
    ["gains","Taux de gain par agent",perAgent(a => percent(a.gagnes,a.prospects),"%")],
    ["manques","Taux d’appels manqués par agent",perAgent(a => percent(a.manques,a.entrants),"%")],
    ["synthese","Synthèse par agent",d => d.agents.flatMap(a => [
      value(a.appels,"nombre",a.label,"Total appels"),value(a.repondus,"nombre",a.label,"Appels répondus"),
      value(percent(a.repondus,a.appels),"%",a.label,"Taux de réponse"),
      value(average(a.secondes,a.chronometres),"s",a.label,"Durée moyenne des appels"),
    ])],
  ],
  satisfaction: [
    ["base","Clients en base",scalar("base")], ["joints","Clients joints",scalar("reached")],
    ["avis","Avis exprimés",scalar("rated")], ["positifs","Avis positifs",scalar("positive")],
    ["satisfaction","Taux de satisfaction",rate("positive","rated")], ["couverture","Couverture de l’enquête",rate("reached","base")],
    ["tres-satisfaits","Très satisfaits parmi les avis",rate("very","rated")], ["refus","Taux de refus",rate("refused","reached")],
    ["reponses","Réponses des clients joints",d => [
      value(d.very,"nombre","Très satisfait"),value(d.satisfied,"nombre","Satisfait"),value(d.unhappy,"nombre","Insatisfait"),
      value(d.refused,"nombre","Refus de participer"),value(d.unknown,"nombre","Ne connaît pas MedTours")]],
    ["produits","Satisfaction par produit",d => d.products.flatMap(r => [
      value(r.count,"nombre",r.label,"Avis"),value(r.positive,"nombre",r.label,"Positifs"),
      value(r.negative,"nombre",r.label,"Négatifs"),value(percent(r.positive,r.count),"%",r.label,"Satisfaction")])],
    ["motifs","Motifs des avis négatifs",breakdown("causes")], ["suites","Suite donnée après l’enquête",breakdown("outcomes")],
    ["priorites","Priorités de relance",breakdown("priorities")],
    ["equipe","Couverture par portefeuille",d => d.team.flatMap(r => [
      value(r.base,"nombre",r.label,"Clients en base"),value(r.reached,"nombre",r.label,"Joints"),value(r.rated,"nombre",r.label,"Avis exprimés"),
      value(percent(r.reached,r.base),"%",r.label,"Couverture"),value(percent(r.positive,r.rated),"%",r.label,"Satisfaction")]), true],
  ],
};

function catalog(leadership) {
  return Object.entries(definitions).map(([id, list]) => ({
    id, label:titles[id], items:list.filter(([, , , restricted]) => !restricted || leadership)
      .map(([key,label]) => ({ id:id+"."+key, label })),
  }));
}

function validDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(s+"T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === s;
}

function parseOptions(body, leadership) {
  const { items, periode = "tout", debut, fin, separateur = ";", tendances = false } = body || {};
  const available = new Set(catalog(leadership).flatMap(g => g.items.map(i => i.id)));
  if (!Array.isArray(items) || !items.length || items.length > available.size || items.some(i => !available.has(i))) {
    throw new RangeError("Sélectionnez au moins un indicateur disponible.");
  }
  if (![";",","].includes(separateur) || typeof tendances !== "boolean") throw new RangeError("Format CSV invalide.");
  if (!["tout","7","30","dates"].includes(periode)) throw new RangeError("Période invalide.");
  if (periode === "dates" && (!validDate(debut) || !validDate(fin) || debut > fin)) {
    throw new RangeError("Saisissez une date de début et une date de fin dans l’ordre chronologique.");
  }
  return { items:new Set(items), separator:separateur, trends:tendances, days:Number(periode) || 0,
    range:periode === "dates" ? { from:debut, to:fin } : null };
}

function kpiCsv(options, facts, survey, personalId) {
  const { separator, items, trends, days, range } = options;
  const lines = [];
  const add = cells => lines.push(cells.map(c => csvCell(c, separator)).join(separator));
  add(["Rubrique","Indicateur","Type de ligne","Ventilation","Série ou mesure","Période du point","Valeur","Unité","Début du filtre","Fin du filtre","Source"]);
  for (const [group, defs] of Object.entries(definitions)) {
    const selected = defs.filter(([key]) => items.has(group+"."+key));
    if (!selected.length) continue;
    const isSurvey = group === "satisfaction";
    const data = isSurvey ? survey : kpiDashboard(facts,group,days,personalId,range);
    for (const [,title,read] of selected) {
      const entries = read(data,trends);
      if (!entries.length) entries.push(value(null,"","","","","Aucune donnée"));
      for (const r of entries) {
        const number = Number.isFinite(r.number) ? String(Number(r.number.toFixed(6))) : "";
        add([titles[group],title,r.series,r.group,r.segment,r.period,separator === ";" ? number.replace(".",",") : number,r.unit,
          isSurvey ? "" : range?.from || data.from,isSurvey ? "" : range?.to || data.today,isSurvey ? "AGILISS · enquête importée" : "Medbox · CRM"]);
      }
    }
  }
  return "\uFEFF"+lines.join("\r\n")+"\r\n";
}

module.exports = { catalog, parseOptions, kpiCsv };
