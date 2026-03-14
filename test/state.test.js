import test from "node:test";
import assert from "node:assert/strict";
import {
  clearContext,
  clearState,
  getStatePaths,
  loadContext,
  loadHistory,
  loadState,
  saveContext,
  saveHistory,
  saveState,
} from "../src/state.js";
import { withTempCwd } from "./test-helpers.js";

test("state helpers persist and clear stateful files", async () => {
  await withTempCwd(async (workspace) => {
    const paths = getStatePaths(workspace);
    saveState({ active: true }, workspace);
    saveHistory({ iterations: [{ iteration: 1 }] }, workspace);
    saveContext("focus here", workspace);

    assert.deepEqual(loadState(workspace), { active: true });
    assert.deepEqual(loadHistory(workspace), { iterations: [{ iteration: 1 }] });
    assert.equal(loadContext(workspace), "focus here");
    assert.equal(paths.stateDir.endsWith(".ralph"), true);

    clearContext(workspace);
    clearState(workspace);

    assert.equal(loadContext(workspace), "");
    assert.equal(loadState(workspace), null);
    assert.deepEqual(loadHistory(workspace), { iterations: [{ iteration: 1 }] });
  });
});

test("state helpers return fallbacks when files do not exist", async () => {
  await withTempCwd(async (workspace) => {
    assert.equal(loadState(workspace), null);
    assert.equal(loadContext(workspace), "");
    assert.deepEqual(loadHistory(workspace), { iterations: [] });
  });
});
