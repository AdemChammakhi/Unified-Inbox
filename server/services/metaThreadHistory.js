"use strict";

// A worker shares each Graph refresh across readers of the same channel and contact.
// Only complete syncs can suppress another fetch; failures can be retried on reopen.
const inFlight = new Map();
const lastSync = new Map();
const FRESH_MS = 15_000;

function refresh(key, sync) {
  if (inFlight.has(key)) return inFlight.get(key);
  const work = Promise.resolve()
    .then(sync)
    .then(() => {
      lastSync.delete(key);
      lastSync.set(key, Date.now());
      if (lastSync.size > 512) lastSync.delete(lastSync.keys().next().value);
    })
    .catch((error) => console.error("Meta conversation refresh failed:", error.message))
    .finally(() => inFlight.delete(key));
  inFlight.set(key, work);
  return work;
}

async function metaThreadHistory({ key, stored, before, afterSync, read, find, sync }) {
  if (afterSync && !before && inFlight.has(key)) {
    await inFlight.get(key);
    stored = await find();
  }
  const page = await read(stored);
  if (before || afterSync || !sync || Date.now() - (lastSync.get(key) || 0) < FRESH_MS) {
    return { ...page, refreshSuggested: false };
  }

  const pending = refresh(key, sync);
  if (page.messages.length) return { ...page, refreshSuggested: true };

  // The first sync can create a conversation under a previously unknown thread ID.
  await pending;
  return { ...await read(await find()), refreshSuggested: false };
}

module.exports = { metaThreadHistory };
