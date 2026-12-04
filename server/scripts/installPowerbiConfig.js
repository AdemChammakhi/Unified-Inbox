"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { configFile, validId } = require("../config/powerbi");

// Only the production deployment writes this file. The HTTP server never serves it.
async function install() {
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > 65536) throw new Error();
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (![data.workspaceId, data.salesId, data.satisfactionId].every(validId) ||
      (data.tenantId && !validId(data.tenantId)) || !/^[0-9a-f]{64}$/.test(data.feedHash)) throw new Error();
  const surveyKeys = ["agents", "produits", "motifs", "flux", "priorites", "entonnoir"];
  if (!data.survey || !surveyKeys.every((key) => Array.isArray(data.survey[key]))) throw new Error();
  const history = data.commercialHistory;
  if (history && (!history.periode || !["plateformes", "etapes", "attente", "agents", "campagnes", "demandes", "quotidien"]
    .every((key) => Array.isArray(history[key])))) throw new Error();

  const destination = configFile();
  await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  const staged = destination + "." + randomUUID();
  try {
    await fs.writeFile(staged, JSON.stringify(data), { mode: 0o600, flag: "wx" });
    await fs.rename(staged, destination);
  } finally {
    await fs.rm(staged, { force: true });
  }
  console.log("Power BI reporting settings installed.");
}

install().catch(() => { console.error("Could not install the private Power BI settings."); process.exitCode = 1; });
