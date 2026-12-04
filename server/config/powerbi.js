"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const validId = (value) => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const configFile = () => process.env.POWERBI_CONFIG_FILE ||
  path.join(__dirname, "../uploads/.powerbi/config.json");

async function privateSettings() {
  try { return JSON.parse(await fs.readFile(configFile(), "utf8")); }
  catch (error) { if (error.code === "ENOENT") return {}; throw error; }
}

module.exports = { validId, configFile, privateSettings };
