"use strict";

const channels = Object.freeze({ facebook: "Facebook", instagram: "Instagram", email: "E-mail", whatsapp: "WhatsApp", telephone: "Téléphone" });
const weekdays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const waitLabels = ["Moins de 1 h", "De 1 à 6 h", "Plus de 6 à 24 h", "Plus de 1 à 3 j", "Plus de 3 à 7 j", "Plus de 7 j", "Heure inconnue"];
const dayInTunis = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Tunis", year: "numeric", month: "2-digit", day: "2-digit" });
const dayMs = 86400000;

function increment(map, label, amount = 1) {
  if (label) map.set(label, (map.get(label) || 0) + amount);
}
function ranked(map) {
  return Array.from(map, ([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr"));
}
function grouped(rows, label, value) {
  const counts = new Map();
  for (const row of rows) increment(counts, row[label], Number(row[value]) || 0);
  return ranked(counts);
}
function timeline(today, days) {
  const points = new Map();
  const date = new Date(today + "T00:00:00Z");
  if (days) {
    date.setUTCDate(date.getUTCDate() + 1 - days);
    for (let i = 0; i < days; i++) {
      points.set(date.toISOString().slice(0, 10), 0);
      date.setUTCDate(date.getUTCDate() + 1);
    }
  } else {
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() - 11);
    for (let i = 0; i < 12; i++) {
      points.set(date.toISOString().slice(0, 7), 0);
      date.setUTCMonth(date.getUTCMonth() + 1);
    }
  }
  return points;
}
function waitBucket(hours) {
  if (!Number.isFinite(hours)) return 6;
  if (hours < 1) return 0;
  if (hours <= 6) return 1;
  if (hours <= 24) return 2;
  if (hours <= 72) return 3;
  return hours <= 168 ? 4 : 5;
}

// Aggregate the same dated snapshot read by Power BI. No conversation, customer or employee identifiers leave this function.
function salesDashboard(snapshot, days, platform, includeTeam = false) {
  const today = dayInTunis.format(new Date(snapshot.actualiseLe));
  const from = days ? new Date(Date.parse(today) - (days - 1) * dayMs).toISOString().slice(0, 10) : null;
  const series = timeline(today, days);
  const hours = weekdays.map((label) => ({ label, counts: Array(12).fill(0) }));
  const platforms = new Map(), stages = new Map(), maturity = new Map(), products = new Map(), blockers = new Map(), campaigns = new Map();
  const agents = new Map();
  const waitingTimes = waitLabels.map((label) => ({ label, count: 0 }));
  const totals = { prospects: 0, unassigned: 0, hot: 0, campaignLeads: 0, productKnown: 0, blockerKnown: 0,
    eligible: 0, waiting: 0, overSix: 0, neverAnswered: 0, received: 0, sent: 0 };
  for (const row of snapshot.prospects) {
    if (platform && row.plateforme !== channels[platform]) continue;
    if (from && (!row.jour || row.jour < from || row.jour > today)) continue;
    totals.prospects++;
    totals.unassigned += Number(!row.affecte);
    const hot = row.maturite === "Chaud";
    totals.hot += Number(hot);
    if (includeTeam) {
      const label = row.affecte ? row.agent : "Non attribué";
      const agent = agents.get(label) || { label, count: 0, hot: 0, waiting: 0 };
      agent.count++; agent.hot += Number(hot); agent.waiting += Number(row.eligible && row.attente);
      agents.set(label, agent);
    }
    increment(stages, row.etape);
    increment(maturity, row.maturite);
    if (row.typologie && row.typologie !== "Non renseignée") { totals.productKnown++; increment(products, row.typologie); }
    if (row.frein) { totals.blockerKnown++; increment(blockers, row.frein); }
    if (row.campagne) {
      totals.campaignLeads++;
      const camp = campaigns.get(row.campagne) || { label: row.campagne, count: 0, hot: 0 };
      camp.count++; camp.hot += Number(hot); campaigns.set(camp.label, camp);
    }
    const canal = platforms.get(row.plateforme) || { label: row.plateforme, count: 0, eligible: 0, neverAnswered: 0, waiting: 0 };
    canal.count++; platforms.set(canal.label, canal);
    totals.received += row.recus; totals.sent += row.envoyes;
    if (row.eligible) {
      totals.eligible++; canal.eligible++;
      if (row.jamaisRepondu) { totals.neverAnswered++; canal.neverAnswered++; }
      if (row.attente) {
        totals.waiting++; canal.waiting++;
        if (row.attenteHeures > 6) totals.overSix++;
        waitingTimes[waitBucket(row.attenteHeures)].count++;
      }
    }
    if (row.jour) {
      const period = days ? row.jour : row.jour.slice(0, 7);
      if (series.has(period)) increment(series, period);
      if (Number.isInteger(row.heure) && row.heure >= 0 && row.heure < 24) {
        const weekDay = (new Date(row.jour + "T00:00:00Z").getUTCDay() + 6) % 7;
        hours[weekDay].counts[Math.floor(row.heure / 2)]++;
      }
    }
  }
  const byCount = (a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr");
  return { actualiseLe: snapshot.actualiseLe, from, today, totals, days, platforms: [...platforms.values()].sort(byCount),
    stages: ranked(stages), maturity: ranked(maturity), products: ranked(products), blockers: ranked(blockers),
    campaigns: [...campaigns.values()].sort(byCount).slice(0, 12), waitingTimes, hours,
    ...(includeTeam && { team: [...agents.values()].sort(byCount) }),
    trend: Array.from(series, ([label, count]) => ({ label, count })) };
}

function satisfactionDashboard(survey, includeTeam = false) {
  const sum = (field) => survey.agents.reduce((n, r) => n + r[field], 0);
  const very = sum("very_sat"), satisfied = sum("somewhat_sat"), unhappy = sum("unsat"), refused = sum("refusal"), unknown = sum("unknown");
  const positive = very + satisfied, rated = positive + unhappy;
  return { base: sum("base"), very, satisfied, unhappy, refused, unknown, positive, rated, reached: rated + refused + unknown,
    ...(includeTeam && { team: survey.agents.map((r) => ({ label: r.agent, base: r.base, positive: r.very_sat + r.somewhat_sat,
      rated: r.very_sat + r.somewhat_sat + r.unsat, reached: r.very_sat + r.somewhat_sat + r.unsat + r.refusal + r.unknown })) }),
    products: survey.produits.map(({ produit, avis, positifs, negatifs }) => ({ label: produit, count: avis, positive: positifs, negative: negatifs })),
    causes: grouped(survey.motifs, "motif", "effectif"),
    outcomes: grouped(survey.flux.filter((r) => ["Satisfait", "Très satisfait"].includes(r.avis)), "suite", "effectif"),
    priorities: grouped(survey.priorites, "priorite", "effectif").sort((a, b) => a.label.localeCompare(b.label, "fr")) };
}

function archiveDashboard(h) {
  const rows = (source, field) => source.map((r) => ({ label: r[field], count: r.effectif }));
  return { period: h.periode, total: h.plateformes.reduce((n, p) => n + p.effectif, 0),
    waiting: h.attente.reduce((n, p) => n + p.effectif, 0),
    unassigned: h.agents.find((a) => a.agent === "Non attribué")?.effectif ?? null,
    platforms: rows(h.plateformes, "plateforme"), stages: rows(h.etapes, "etape"), waits: rows(h.attente, "delai"),
    products: rows(h.demandes, "produit"), trend: rows(h.quotidien, "jour"),
    campaigns: h.campagnes.map((r) => ({ label: r.campagne, count: r.effectif, share: r.partChauds })) };
}

module.exports = { salesDashboard, satisfactionDashboard, archiveDashboard, channels, dayInTunis };
