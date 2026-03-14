import test from "node:test";
import assert from "node:assert/strict";
import {
  formatConfigValue,
  getConfigPath,
  getConfigValue,
  loadConfig,
  parseConfigValue,
  resolveDoctorConfig,
  resolveLoopConfig,
  saveConfig,
  setConfigValue,
  unsetConfigValue,
  validateConfigKey,
} from "../src/config.js";
import { withTempCwd } from "./test-helpers.js";

test("config module saves, loads, sets, and unsets values", async () => {
  await withTempCwd(async (workspace) => {
    assert.match(getConfigPath(workspace), /\.ralph[\\/]+config\.json$/);
    assert.deepEqual(loadConfig(workspace), {});

    let config = setConfigValue({}, "agent", "claude");
    config = setConfigValue(config, "build.model", "sonnet");
    saveConfig(config, workspace);

    assert.deepEqual(loadConfig(workspace), {
      agent: "claude",
      build: { model: "sonnet" },
    });
    assert.equal(getConfigValue(config, "build.model"), "sonnet");

    config = unsetConfigValue(config, "build.model");
    saveConfig(config, workspace);
    assert.deepEqual(loadConfig(workspace), { agent: "claude" });
    assert.equal(getConfigValue(config, "build.model"), undefined);
    assert.deepEqual(unsetConfigValue(config, "build.model"), { agent: "claude" });

    saveConfig({}, workspace);
    assert.deepEqual(loadConfig(workspace), {});
  });
});

test("config module resolves defaults and parses primitive values", () => {
  const config = {
    agent: "claude",
    model: "sonnet",
    build: {
      maxIterations: 9,
      agentBinary: "claude",
    },
    doctor: {
      agent: "claude",
    },
  };

  const build = resolveLoopConfig(config, "build");
  assert.equal(build.agent, "claude");
  assert.equal(build.model, "sonnet");
  assert.equal(build.maxIterations, 9);
  assert.equal(build.agentBinary, "claude");

  const doctor = resolveDoctorConfig(config);
  assert.deepEqual(doctor, { agent: "claude", agentBinary: "" });

  assert.equal(parseConfigValue("true"), true);
  assert.equal(parseConfigValue("false"), false);
  assert.equal(parseConfigValue("12"), 12);
  assert.equal(parseConfigValue("1.5"), 1.5);
  assert.equal(parseConfigValue("null"), null);
  assert.equal(parseConfigValue("hello"), "hello");
  assert.equal(formatConfigValue(true), "true");
  assert.equal(formatConfigValue("sonnet"), "sonnet");
  assert.equal(getConfigValue(config, "missing.key"), undefined);
  assert.equal(validateConfigKey("agent"), true);
  assert.equal(validateConfigKey("build.model"), true);
  assert.equal(validateConfigKey("doctor.agentBinary"), true);
  assert.equal(validateConfigKey("wat"), false);
  assert.equal(validateConfigKey("build.wat"), false);
  assert.equal(validateConfigKey("build.extra.value"), false);
});
