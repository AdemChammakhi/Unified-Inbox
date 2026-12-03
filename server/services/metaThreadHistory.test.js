"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { metaThreadHistory } = require("./metaThreadHistory");

function controlledSync(key, seeded) {
  let messages = [...seeded];
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  return {
    calls: () => calls,
    release,
    load: (options = {}) => metaThreadHistory({
      key, stored: ["old"], find: async () => ["resolved"],
      read: async ids => ({ messages: [...messages], hasMore: false, ids }),
      sync: async () => { calls++; await gate; messages.push("new"); },
      ...options,
    }),
  };
}

test("stored histories return before the provider and share one refresh", async () => {
  const thread = controlledSync("facebook:cached", ["stored"]);
  const [first, second] = await Promise.all([thread.load(), thread.load()]);
  assert.deepEqual(first.messages, ["stored"]);
  assert.equal(first.refreshSuggested, true);
  assert.equal(second.refreshSuggested, true);
  assert.equal(thread.calls(), 1);
  const update = thread.load({ afterSync: true });
  thread.release();
  const refreshed = await update;
  assert.deepEqual(refreshed.messages, ["stored", "new"]);
  assert.equal(refreshed.refreshSuggested, false);
  assert.equal((await thread.load()).refreshSuggested, false);
  assert.equal(thread.calls(), 1);
});

test("the cold first page resolves conversation IDs after the provider writes", async () => {
  const thread = controlledSync("instagram:cold", []);
  const pending = thread.load();
  thread.release();
  const page = await pending;
  assert.deepEqual(page.messages, ["new"]);
  assert.deepEqual(page.ids, ["resolved"]);
  assert.equal(page.refreshSuggested, false);
});

test("pagination and a completed follow-up perform one local read and no provider call", async () => {
  const thread = controlledSync("facebook:older", ["stored"]);
  let reads = 0;
  const read = async () => { reads++; return { messages: ["stored"], hasMore: true }; };
  const older = await thread.load({ before: "2026-01-15T12:00:00Z", read });
  assert.equal(older.hasMore, true);
  assert.equal(older.refreshSuggested, false);
  await thread.load({ afterSync: true, read });
  assert.equal(reads, 2);
  assert.equal(thread.calls(), 0);
});
