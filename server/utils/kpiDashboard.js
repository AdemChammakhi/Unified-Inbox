"use strict";

const { STAGES } = require("../constants/pipeline");
const { dayInTunis } = require("./reportDashboards");

const stageOrder = new Map(STAGES.map(s => [s.label, s.ordinal]));
const total = (rows, field = "n") => rows.reduce((sum, r) => sum + r[field], 0);
const amount = (rows, flag) => total(rows.filter(r => r[flag]));
const descending = (a,b) => b.count - a.count || a.label.localeCompare(b.label, "fr");

function groups(rows, field, weight = "n") {
  const counts = new Map();
  for (const r of rows) counts.set(r[field], (counts.get(r[field]) || 0) + r[weight]);
  return Array.from(counts, ([label,count]) => ({ label,count })).sort(descending);
}

function matrix(rows, group, segment) {
  const keys = [...new Set(rows.map(r => r[segment]))].sort((a,b) => a.localeCompare(b,"fr"));
  const buckets = new Map();
  for (const r of rows) {
    if (!buckets.has(r[group])) buckets.set(r[group], new Map());
    const bucket = buckets.get(r[group]);
    bucket.set(r[segment], (bucket.get(r[segment]) || 0) + r.n);
  }
  return { keys, rows: Array.from(buckets, ([label,bucket]) => ({
    label, values: keys.map(key => bucket.get(key) || 0), count: [...bucket.values()].reduce((a,b) => a+b,0)
  })).sort(descending) };
}

function calendar(rows, from, today, monthly) {
  // Daily points for selected date windows, monthly points for the full history.
  const first = monthly ? rows.reduce((day,r) => r.jour < day ? r.jour : day, today) : from;
  const cursor = new Date((monthly ? first.slice(0,7)+"-01" : first)+"T00:00:00Z");
  const buckets = new Map();
  while (cursor.toISOString().slice(0,10) <= today) {
    const label = cursor.toISOString().slice(0, monthly ? 7 : 10);
    buckets.set(label, {label, n:0, sansEtape:0, sansReponse:0, rdv:0, manques:0, secondes:0, chronometres:0});
    if (monthly) cursor.setUTCMonth(cursor.getUTCMonth()+1);
    else cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  return buckets;
}

function evolution(rows, from, today, monthly, isCall) {
  const series = calendar(rows, from, today, monthly);
  for (const r of rows) {
    const point = series.get(r.jour.slice(0,monthly ? 7 : 10));
    if (!point) continue;
    point.n += r.n;
    if (isCall) {
      if (r.manque) point.manques += r.n;
      point.secondes += r.secondes;
      point.chronometres += r.chronometres;
    } else {
      if (r.sansEtape) point.sansEtape += r.n;
      if (!r.repondu) point.sansReponse += r.n;
      if (r.rdv) point.rdv += r.n;
    }
  }
  return Array.from(series.values(), p => ({...p, moyenne:p.chronometres ? p.secondes/p.chronometres : null}));
}

function agentSummary(dossiers, appels) {
  const agents = new Map();
  function entry(r) {
    if (!agents.has(r.agentId)) agents.set(r.agentId, { label:r.agent, prospects:0, gagnes:0, appels:0,
      repondus:0, entrants:0, manques:0, secondes:0, chronometres:0 });
    return agents.get(r.agentId);
  }
  for (const r of dossiers) {
    const agent = entry(r);
    agent.prospects += r.n;
    if (r.gagne) agent.gagnes += r.n;
  }
  for (const r of appels) {
    const agent = entry(r);
    agent.appels += r.n;
    if (r.repondu) agent.repondus += r.n;
    if (r.entrant) agent.entrants += r.n;
    if (r.manque) agent.manques += r.n;
    agent.secondes += r.secondes;
    agent.chronometres += r.chronometres;
  }
  return [...agents.values()].sort((a,b)=> b.appels-a.appels || b.prospects-a.prospects || a.label.localeCompare(b.label,"fr"));
}

function kpiDashboard(facts, page, days, personalId = null, range = null) {
  const snapshotDay = dayInTunis.format(new Date(facts.actualiseLe));
  const today = range && range.to < snapshotDay ? range.to : snapshotDay;
  const from = range ? range.from : days ? new Date(Date.parse(today)-(days-1)*86400000).toISOString().slice(0,10) : null;
  const monthly = !from || (Date.parse(today) - Date.parse(from)) / 86400000 >= 366;
  const matches = r => r.jour && r.jour <= today && (!from || r.jour >= from);
  const meta = {actualiseLe:facts.actualiseLe, from, today};
  if (page === "agents") {
    const allowed = r => matches(r) && (personalId === null || r.agentId === personalId);
    const dossiers = facts.dossiers.filter(allowed);
    const calls = facts.appels.filter(allowed);
    return {...meta, agents:agentSummary(dossiers,calls), ouverts:matrix(dossiers.filter(r=>r.ouvert),"agent","statut")};
  }
  if (page === "appels") {
    const calls = facts.appels.filter(matches);
    return {...meta, n:total(calls), manques:amount(calls,"manque"), repondus:amount(calls,"repondu"),
      entrants:amount(calls,"entrant"), sansReponse:amount(calls,"sansReponse"), secondes:total(calls,"secondes"),
      chronometres:total(calls,"chronometres"), statuts:groups(calls,"statut"), canaux:groups(calls,"canal"),
      evolution:evolution(calls,from,today,monthly,true)};
  }
  const dossiers = facts.dossiers.filter(matches);
  const etapes = groups(dossiers,"etape").sort((a,b)=>(stageOrder.get(a.label)??100)-(stageOrder.get(b.label)??100));
  if (page === "prospects") {
    const byDate = matrix(dossiers.map(r=>({...r,periode:r.jour.slice(0,monthly ? 7 : 10)})),"periode","plateforme");
    const byLabel = new Map(byDate.rows.map(r=>[r.label,r]));
    const periods = calendar(dossiers,from,today,monthly);
    const terminal = amount(dossiers,"terminal");
    return {...meta, terminaux:[{label:"Terminaux",count:terminal},{label:"Non terminaux",count:total(dossiers)-terminal}],
      gagnes:groups(dossiers.filter(r=>r.gagne),"etape"), statuts:groups(dossiers,"statut"), etapes,
      durees:groups(facts.durees.filter(matches),"etape","heures"), plateformeStatut:matrix(dossiers,"plateforme","statut"),
      evolution:{keys:byDate.keys,rows:[...periods.keys()].map(label=>byLabel.get(label) || {label,values:byDate.keys.map(()=>0),count:0})}};
  }
  const n = total(dossiers), repondus = amount(dossiers,"repondu");
  return {...meta,n,repondus,sansReponse:n-repondus,sansEtape:amount(dossiers,"sansEtape"),rdv:amount(dossiers,"rdv"),
    gagnes:amount(dossiers,"gagne"),campagnes:groups(dossiers,"campagne"),plateformes:groups(dossiers,"plateforme"),
    etapes,evolution:evolution(dossiers,from,today,monthly,false)};
}

module.exports = { kpiDashboard };
