"use strict";

const contacts = require("./contacts");

const timingKey = (id) => "stage-timing-" + id;

// The dossier transaction holds the conversation lock. Each interval belongs to
// this conversation even when several platforms share one customer.
async function recordStage(t, { id, contactId, previous, next, observedAt, initialAt }) {
  if (!contactId) return;
  const key = timingKey(id);
  const saved = await contacts.readCustomField(t, contactId, key);
  const intervals = saved ? JSON.parse(saved) : [];
  const at = observedAt.toISOString();
  if (!intervals.length && initialAt && previous) {
    intervals.push({ stage: previous, start: initialAt.toISOString() });
  }
  const last = intervals[intervals.length - 1];
  if (last && last.stage === next && previous === next) {
    if (!saved) await contacts.writeCustomField(t, contactId, key, JSON.stringify(intervals));
    return;
  }
  // An outside import may change a pair without a dated transition. Do not
  // attribute an unobserved interval to the stage in the old anchor.
  if (last && !last.end && last.stage === previous && last.start <= at) last.end = at;
  intervals.push({ stage: next, start: at });
  await contacts.writeCustomField(t, contactId, key, JSON.stringify(intervals));
}

module.exports = { timingKey, recordStage };
