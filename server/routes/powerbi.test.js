"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const users = require("../db/users");
const router = require("./powerbi");
const { salesDashboard, satisfactionDashboard } = require("../utils/reportDashboards");

test("exports only reporting fields and measures waits at refresh time in Tunis", () => {
  const now = new Date("2026-10-07T06:00:00Z");
  const source = {
    platform: "whatsapp", source: "WhatsApp — Pub: Campagne test", agent: "Équipe A", agentId: "3",
    firstContact: "2026-10-06T23:45:00Z", lastContact: "2026-10-06T23:45:00Z",
    messagesIn: 2, messagesOut: 0, awaitingReply: true, freinCode: "autre",
    freinNote: "texte privé", lastMessage: "message privé", phone: "privé", name: "privé", customerId: "privé",
  };
  const row = router.toProspect(source, now);
  assert.equal(row.jour, "2026-10-07");
  assert.equal(row.heure, 0);
  assert.equal(row.frein, "Autre");
  assert.equal(row.attenteHeures, 6.25);
  assert.equal(row.jamaisRepondu, true);
  assert.equal(row.campagne, "Campagne test");
  assert.doesNotMatch(JSON.stringify(row), /privé|customerId|lastMessage/);
  const phone = router.toProspect({ ...source, platform: "telephone", source: "Appel entrant", messagesIn: 0 }, now);
  assert.equal(phone.eligible, false);
  assert.equal(phone.jamaisRepondu, false);
  assert.equal(phone.attenteHeures, null);
  assert.equal(phone.campagne, null);
});

test("only validated private Microsoft report IDs become embed links", () => {
  const workspace = "aaaaaaaa-1111-2222-3333-444444444444";
  const report = "bbbbbbbb-1111-2222-3333-444444444444";
  const config = { POWERBI_WORKSPACE_ID: workspace };
  assert.equal(router.reportLinks(report, {}), null);
  assert.equal(router.reportLinks("https://example.com/report", config), null);
  const { embed, open } = router.reportLinks(report, config);
  assert.equal(new URL(embed).origin, "https://app.powerbi.com");
  assert.equal(new URL(embed).searchParams.get("groupId"), workspace);
  assert.equal(new URL(embed).searchParams.get("reportId"), report);
  assert.equal(open, "https://app.powerbi.com/groups/" + workspace + "/reports/" + report);
});

test("report and refresh endpoints enforce separate accounts and handle missing private extracts", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "medtours-report-test-"));
  const settings = { POWERBI_DATA_DIR: directory, POWERBI_CONFIG_FILE: path.join(directory, "config.json"), POWERBI_FEED_PASSWORD: "test-read-only",
    JWT_SECRET: "test-reports-jwt", POWERBI_WORKSPACE_ID: "", POWERBI_SALES_REPORT_ID: "", POWERBI_SATISFACTION_REPORT_ID: "" };
  for (const [key, value] of Object.entries(settings)) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => { if (original === undefined) delete process.env[key]; else process.env[key] = original; });
  }
  t.after(() => rm(directory, { recursive: true, force: true }));
  t.mock.method(users, "findById", async (id) => ({ role: id, isActive: true }));
  const app = express();
  app.use("/api/powerbi", router);
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const request = (url, authorization) => fetch("http://127.0.0.1:" + server.address().port + "/api/powerbi/" + url,
    { headers: authorization ? { Authorization: authorization } : {} });
  const bearer = (role) => "Bearer " + jwt.sign({ id: role }, settings.JWT_SECRET);
  const basic = "Basic " + Buffer.from("powerbi:test-read-only").toString("base64");
  assert.equal((await request("reports")).status, 401);
  assert.equal((await request("reports", bearer("marketing"))).status, 403);
  assert.equal((await request("dashboard/commercial")).status, 401);
  assert.equal((await request("dashboard/satisfaction", basic)).status, 401);
  assert.equal((await request("dashboard/archives", bearer("outside"))).status, 403);
  assert.equal((await request("dashboard/commercial?periode=0", bearer("marketing"))).status, 400);
  assert.equal((await request("dashboard/commercial?canal=constructor", bearer("marketing"))).status, 400);
  t.mock.method(require("./exports"), "buildProspectRows", async () => [{
    platform: "whatsapp", agent: "Nom réservé", agentId: "1", name: "Client privé", phone: "téléphone privé",
    maturity: "Chaud", messagesIn: 1, awaitingReply: true, firstContact: new Date(), lastContact: new Date(),
  }]);
  for (const role of ["admin", "manager", "marketing"]) {
    const result = await request("dashboard/commercial?periode=7&canal=whatsapp", bearer(role));
    assert.equal(result.status, 200);
    const board = await result.json();
    assert.equal(board.totals.prospects, 1);
    assert.equal(board.totals.neverAnswered, 1);
    assert.equal(board.team?.[0]?.label, role === "marketing" ? undefined : "Nom réservé");
    assert.doesNotMatch(JSON.stringify(board), /Client privé|téléphone privé|agentId/);
  }
  assert.equal((await request("dashboard/archives", bearer("marketing"))).status, 503);
  for (const role of ["admin", "manager"]) {
    const result = await request("reports", bearer(role));
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).preview, { commercial: null, satisfaction: null });
  }
  assert.equal((await request("satisfaction", bearer("admin"))).status, 401);
  assert.equal((await request("prospects")).status, 401);
  assert.equal((await request("satisfaction", basic)).status, 503);
  const survey = { agents: [{ base: 10, very_sat: 1, somewhat_sat: 2, unsat: 1, refusal: 1, unknown: 1 }], entonnoir: [] };
  await writeFile(path.join(directory, "survey.json"), JSON.stringify(survey));
  const summary = (await (await request("reports", bearer("admin"))).json()).preview.satisfaction;
  assert.equal(summary.positive, 3);
  assert.equal(summary.rated, 4);
  assert.equal(summary.reached, 6);
  assert.deepEqual(await (await request("satisfaction", basic)).json(), survey);
  delete process.env.POWERBI_FEED_PASSWORD;
  assert.equal((await request("satisfaction", basic)).status, 503);
  const { createHash } = require("node:crypto");
  const { spawnSync } = require("node:child_process");
  const configuration = {
    workspaceId: "aaaaaaaa-1111-2222-3333-444444444444",
    salesId: "bbbbbbbb-1111-2222-3333-444444444444",
    satisfactionId: "cccccccc-1111-2222-3333-444444444444",
    feedHash: createHash("sha256").update("powerbi:test-read-only").digest("hex"),
    survey: { ...survey, produits: [], motifs: [], flux: [], priorites: [] },
    commercialHistory: { periode: { debut: "2020-01-01", fin: "2020-01-02" },
      plateformes: [{ plateforme: "E-mail", effectif: 5 }], agents: [{ agent: "Nom réservé", effectif: 2 }],
      etapes: [], attente: [], campagnes: [], demandes: [], quotidien: [] },
  };
  const installed = spawnSync(process.execPath, [path.join(__dirname, "../scripts/installPowerbiConfig.js")], {
    input: JSON.stringify(configuration), encoding: "utf8",
  });
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal((await request("satisfaction", basic)).status, 200);
  const configured = await (await request("reports", bearer("manager"))).json();
  assert.equal(new URL(configured.reports.commercial.embed).searchParams.get("reportId"), configuration.salesId);
  assert.equal(configured.preview.satisfaction, null);
  assert.doesNotMatch(JSON.stringify(configured), /feedHash|test-read-only/);
  const surveyBoard = await (await request("dashboard/satisfaction", bearer("marketing"))).json();
  assert.equal(surveyBoard.positive, 3);
  assert.equal(surveyBoard.team, undefined);
  const archived = await (await request("dashboard/archives", bearer("marketing"))).json();
  assert.equal(archived.total, 5);
  assert.doesNotMatch(JSON.stringify(archived), /Nom réservé|feedHash/);
});

test("native dashboard denominators, Tunis day boundaries and wait buckets", () => {
  const at = "2026-12-03T23:30:00Z";
  const make = (override) => ({ plateforme: "Facebook", jour: "2026-12-04", heure: 0, etape: "Contact établi",
    maturite: "Chaud", affecte: true, agent: "Interne", eligible: true, attente: true, jamaisRepondu: true,
    recus: 2, envoyes: 0, attenteHeures: 6, ...override });
  const snap = { actualiseLe: at, prospects: [make({}), make({attenteHeures: 7}), make({jour: "2026-11-27"}),
    make({jour: "2026-11-28", plateforme:"Téléphone", eligible:false, attente:false, jamaisRepondu:false}),
    make({jour:null, heure:null})] };
  const board = salesDashboard(snap, 7, "");
  assert.equal(board.from, "2026-11-28");
  assert.equal(board.totals.prospects, 3);
  assert.equal(board.totals.eligible, 2);
  assert.equal(board.totals.overSix, 1);
  assert.equal(board.waitingTimes[1].count, 1);
  assert.equal(board.waitingTimes[2].count, 1);
  assert.equal(board.trend.length, 7);
  assert.equal(board.trend[6].count, 2);
  assert.equal(board.hours[4].counts[0], 2);
  assert.equal(salesDashboard(snap, 0, "").totals.prospects, 5);
  assert.equal(salesDashboard(snap, 7, "telephone").totals.eligible, 0);
  assert.doesNotMatch(JSON.stringify(board), /Interne/);
  const data = { agents:[{agent:"Interne", base:30, very_sat:1, somewhat_sat:3, unsat:2, refusal:3, unknown:1}],
    produits:[], motifs:[], priorites:[], flux:[{avis:"Insatisfait",suite:"Ne plus contacter",effectif:2},
      {avis:"Satisfait",suite:"Vente",effectif:3},{avis:"Très satisfait",suite:"Vente",effectif:1}] };
  const survey = satisfactionDashboard(data);
  assert.deepEqual([survey.positive,survey.rated,survey.reached,survey.base],[4,6,10,30]);
  assert.deepEqual(survey.outcomes,[{label:"Vente",count:4}]);
  assert.doesNotMatch(JSON.stringify(survey), /Interne/);
});
