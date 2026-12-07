"use strict";

const express = require("express");
const { createHash, timingSafeEqual } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { protect, authorize } = require("../middleware/auth");
const { freinLabel } = require("../utils/leadFrein");
const prospectExport = require("./exports");
const { salesDashboard, satisfactionDashboard, archiveDashboard, channels, dayInTunis } = require("../utils/reportDashboards");
const { validId, privateSettings } = require("../config/powerbi");
const dashboardFacts = require("../db/dashboardFacts");
const { kpiDashboard } = require("../utils/kpiDashboard");
const { catalog, parseOptions, kpiCsv } = require("../utils/kpiCsv");

const router = express.Router();
async function readExtract(file) {
  const directory = process.env.POWERBI_DATA_DIR || path.join(__dirname, "../data/powerbi");
  try {
    return JSON.parse(await fs.readFile(path.join(directory, file), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
const hourInTunis = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Tunis", hour: "2-digit", hourCycle: "h23" });

function reportLinks(reportId, env = process.env) {
  const workspace = env.POWERBI_WORKSPACE_ID;
  if (!validId(workspace) || !validId(reportId)) return null;
  const url = new URL("https://app.powerbi.com/reportEmbed");
  url.search = new URLSearchParams({ reportId, groupId: workspace, autoAuth: "true" }).toString();
  if (validId(env.POWERBI_TENANT_ID)) url.searchParams.set("ctid", env.POWERBI_TENANT_ID);
  return { embed: url.href, open: "https://app.powerbi.com/groups/" + workspace + "/reports/" + reportId };
}

// The Basic credential is stored in the semantic model's connection settings.
async function feedAuth(req, res, next) {
  try {
    const settings = await privateSettings();
    const digest = (value) => createHash("sha256").update(value).digest();
    const expected = process.env.POWERBI_FEED_PASSWORD ? digest("powerbi:" + process.env.POWERBI_FEED_PASSWORD)
      : /^[0-9a-f]{64}$/.test(settings.feedHash || "") ? Buffer.from(settings.feedHash, "hex") : null;
    if (!expected) return res.status(503).json({ message: "Le flux Power BI est désactivé." });
    const match = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(req.get("authorization") || "");
    if (match && timingSafeEqual(digest(Buffer.from(match[1], "base64")), expected)) {
      res.locals.powerbi = settings;
      return next();
    }
    return res.set("WWW-Authenticate", 'Basic realm="Medtours Power BI", charset="UTF-8"')
      .status(401).json({ message: "Identifiants du flux requis." });
  } catch (error) { return next(error); }
}

function toProspect(row, refreshedAt) {
  const first = row.firstContact ? new Date(row.firstContact) : null;
  const last = row.lastContact ? new Date(row.lastContact) : null;
  const hasFirst = first && Number.isFinite(first.getTime());
  const hasLast = last && Number.isFinite(last.getTime());
  const incoming = Number(row.messagesIn) || 0;
  const outgoing = Number(row.messagesOut) || 0;
  const eligible = row.platform !== "telephone" && incoming > 0;
  const waiting = eligible && row.awaitingReply === true;
  const start = (row.source || "").indexOf(" — Pub: ");
  return {
    plateforme: channels[row.platform] || "Autre",
    etape: row.classificationLabel || "Non renseignée",
    maturite: row.maturity || "Non renseignée",
    typologie: row.typologieLabel || "Non renseignée",
    agent: row.agent || "Non attribué",
    affecte: Boolean(row.agentId),
    campagne: start < 0 ? null : row.source.slice(start + " — Pub: ".length),
    frein: freinLabel(row.freinCode) || null,
    jour: hasFirst ? dayInTunis.format(first) : null,
    heure: hasFirst ? Number(hourInTunis.format(first)) : null,
    recus: incoming,
    envoyes: outgoing,
    eligible,
    attente: waiting,
    jamaisRepondu: eligible && outgoing === 0,
    attenteHeures: waiting && hasLast ? Math.max(0, (refreshedAt.getTime() - last.getTime()) / 3600000) : null,
  };
}

let latest;
let loading;
async function readProspects() {
  if (latest && Date.now() - latest.timestamp < 60000) return latest.payload;
  if (!loading) {
    loading = prospectExport.buildProspectRows({}).then((rows) => {
      if (rows.truncated) throw new Error("L’export de prospects est incomplet.");
      const now = new Date();
      const payload = { actualiseLe: now.toISOString(), prospects: rows.map((row) => toProspect(row, now)) };
      latest = { timestamp: now.getTime(), payload };
      return payload;
    }).finally(() => { loading = null; });
  }
  return loading;
}

const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0);
function surveyPreview(survey) {
  const base = sum(survey.agents, "base");
  const positive = sum(survey.agents, "very_sat") + sum(survey.agents, "somewhat_sat");
  const rated = positive + sum(survey.agents, "unsat");
  const reached = rated + sum(survey.agents, "refusal") + sum(survey.agents, "unknown");
  return { base, reached, rated, positive, entonnoir: survey.entonnoir.map(({ etape, effectif }) => ({ libelle: etape, effectif })) };
}
function salesPreview(history) {
  return {
    total: sum(history.plateformes, "effectif"),
    attente: sum(history.attente, "effectif"),
    plusDeSixHeures: sum(history.attente.filter((item) => item.ordre >= 3), "effectif"),
    plateformes: history.plateformes.map(({ plateforme, effectif }) => ({ libelle: plateforme, effectif })),
    periode: history.periode,
  };
}

router.use("/dashboard", protect, authorize("admin", "manager", "marketing"), (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
async function surveyExtract() {
  return (await privateSettings()).survey || readExtract("survey.json");
}
router.get("/dashboard/export/catalogue", (req,res) => {
  res.json(catalog(req.user.role !== "marketing"));
});
router.post("/dashboard/export/csv", async (req,res,next) => {
  const leadership = req.user.role !== "marketing";
  let options;
  try {
    options = parseOptions(req.body, leadership);
  } catch (error) {
    return res.status(400).json({ message:error.message });
  }
  try {
    const selected = [...options.items];
    const needsSurvey = selected.some(id => id.startsWith("satisfaction."));
    const [facts, survey] = await Promise.all([
      selected.some(id => !id.startsWith("satisfaction.")) ? dashboardFacts.readFacts() : null,
      needsSurvey ? surveyExtract() : null,
    ]);
    if (needsSurvey && !survey) return res.status(503).json({ message:"Aucune enquête de satisfaction importée." });
    const personalId = leadership ? null : String(req.user._id ?? req.user.id);
    const file = kpiCsv(options, facts, survey && satisfactionDashboard(survey, leadership), personalId);
    res.attachment("indicateurs-medtours.csv").type("text/csv; charset=utf-8").send(file);
  } catch (error) { next(error); }
});
router.get("/dashboard/indicateurs", async (req, res, next) => {
  const { page = "accueil", periode = "tout" } = req.query;
  if (!["accueil", "prospects", "appels", "agents"].includes(page) || !["tout", "7", "30"].includes(periode)) {
    return res.status(400).json({ message: "Page ou période invalide." });
  }
  try {
    const personalId = req.user.role === "marketing" ? String(req.user._id ?? req.user.id) : null;
    res.json(kpiDashboard(await dashboardFacts.readFacts(), page, periode === "tout" ? 0 : Number(periode), personalId));
  } catch (error) { next(error); }
});
router.get("/dashboard/commercial", async (req, res, next) => {
  const { periode = "tout", canal = "" } = req.query;
  if (!["tout", "7", "30"].includes(periode) || (canal !== "" && (typeof canal !== "string" || !Object.hasOwn(channels, canal)))) {
    return res.status(400).json({ message: "Période ou canal invalide." });
  }
  try {
    res.json(salesDashboard(await readProspects(), periode === "tout" ? 0 : Number(periode), canal, req.user.role !== "marketing"));
  } catch (error) { next(error); }
});
router.get("/dashboard/satisfaction", async (req, res, next) => {
  try {
    const data = await surveyExtract();
    if (!data) return res.status(503).json({ message: "Aucune enquête de satisfaction importée." });
    res.json(satisfactionDashboard(data, req.user.role !== "marketing"));
  } catch (error) { next(error); }
});
router.get("/dashboard/archives", async (_req, res, next) => {
  try {
    const data = (await privateSettings()).commercialHistory || await readExtract("commercial.json");
    if (!data) return res.status(503).json({ message: "Aucun export commercial archivé." });
    res.json(archiveDashboard(data));
  } catch (error) { next(error); }
});

router.get("/reports", protect, authorize("admin", "manager"), async (req, res, next) => {
  try {
    const settings = await privateSettings();
    const workspace = { POWERBI_WORKSPACE_ID: process.env.POWERBI_WORKSPACE_ID || settings.workspaceId,
      POWERBI_TENANT_ID: process.env.POWERBI_TENANT_ID || settings.tenantId };
    const reports = {
      commercial: reportLinks(process.env.POWERBI_SALES_REPORT_ID || settings.salesId, workspace),
      satisfaction: reportLinks(process.env.POWERBI_SATISFACTION_REPORT_ID || settings.satisfactionId, workspace),
    };
    const [history, survey] = await Promise.all([
      reports.commercial ? null : readExtract("commercial.json"),
      reports.satisfaction ? null : settings.survey || readExtract("survey.json"),
    ]);
    res.json({ reports, preview: { commercial: history && salesPreview(history), satisfaction: survey && surveyPreview(survey) } });
  } catch (error) { next(error); }
});
router.get("/prospects", feedAuth, async (req, res, next) => {
  try {
    if (req.query.vue === "indicateurs") {
      res.set("Cache-Control", "private, no-store");
      return res.json(await dashboardFacts.readFacts());
    }
    res.json(await readProspects());
  } catch (error) { next(error); }
});
router.get("/satisfaction", feedAuth, async (req, res, next) => {
  try {
    const survey = res.locals.powerbi.survey || await readExtract("survey.json");
    if (!survey) return res.status(503).json({ message: "L’extrait de l’enquête est indisponible." });
    res.json(survey);
  } catch (error) { next(error); }
});

module.exports = router;
module.exports.toProspect = toProspect;
module.exports.reportLinks = reportLinks;
