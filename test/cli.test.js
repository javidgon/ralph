import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  HELP_TEXT,
  main,
  nextValue,
  parseDoctorOptions,
  parseLoopOptions,
  printStatus,
  runConfigCommand,
  runInit,
} from "../src/cli.js";
import { getConfigPath, loadConfig } from "../src/config.js";
import { saveContext, saveHistory, saveState } from "../src/state.js";
import { captureConsole, withTempCwd } from "./test-helpers.js";

test("runInit creates Ralph scaffold files and gitignore entry", async () => {
  await withTempCwd(async (workspace) => {
    runInit([]);

    const expectedFiles = [
      "PROMPT_bootstrap.md",
      "PROMPT_spec.md",
      "PROMPT_build.md",
      "PROMPT_plan.md",
      "AGENTS.md",
      "IMPLEMENTATION_PLAN.md",
      join("specs", "README.md"),
      ".gitignore",
    ];

    for (const relativePath of expectedFiles) {
      assert.equal(existsSync(join(workspace, relativePath)), true, relativePath);
    }

    const gitignore = readFileSync(join(workspace, ".gitignore"), "utf8");
    assert.match(gitignore, /\.ralph\//);

    writeFileSync(join(workspace, "AGENTS.md"), "custom\n");
    runInit([]);
    assert.equal(readFileSync(join(workspace, "AGENTS.md"), "utf8"), "custom\n");

    runInit(["--force"]);
    assert.match(readFileSync(join(workspace, "AGENTS.md"), "utf8"), /# AGENTS\.md/);
  });
});

test("parseLoopOptions parses build flags and passthrough args", async () => {
  await withTempCwd(async (workspace) => {
    runInit([]);

    const options = parseLoopOptions("build", [
      "--agent",
      "claude",
      "--max-iterations",
      "3",
      "--model",
      "gpt-5-codex",
      "--completion-token",
      "DONE",
      "--sandbox",
      "danger-full-access",
      "--search",
      "--skip-git-repo-check",
      "--agent-binary",
      "claude",
      "--",
      "--config",
      "model_reasoning_effort=\"high\"",
    ]);

    assert.equal(options.mode, "build");
    assert.equal(options.agent, "claude");
    assert.equal(options.maxIterations, 3);
    assert.equal(options.model, "gpt-5-codex");
    assert.equal(options.completionToken, "DONE");
    assert.equal(options.sandbox, "danger-full-access");
    assert.equal(options.search, true);
    assert.equal(options.skipGitRepoCheck, true);
    assert.equal(options.agentBinary, "claude");
    assert.deepEqual(options.agentArgs, ["--config", "model_reasoning_effort=\"high\""]);
    assert.equal(options.promptFile, join(workspace, "PROMPT_build.md"));
  });
});

test("parseLoopOptions defaults bootstrap to a single iteration and bootstrap prompt", async () => {
  await withTempCwd(async (workspace) => {
    runInit([]);

    const options = parseLoopOptions("bootstrap", []);

    assert.equal(options.mode, "bootstrap");
    assert.equal(options.maxIterations, 1);
    assert.equal(options.promptFile, join(workspace, "PROMPT_bootstrap.md"));
  });
});

test("parseLoopOptions parses spec mode and requires a description", async () => {
  await withTempCwd(async (workspace) => {
    runInit([]);

    const options = parseLoopOptions("spec", ["Add", "CSV", "export", "--model", "gpt-5-codex"]);

    assert.equal(options.mode, "spec");
    assert.equal(options.maxIterations, 1);
    assert.equal(options.promptFile, join(workspace, "PROMPT_spec.md"));
    assert.equal(options.taskDescription, "Add CSV export");
    assert.equal(options.model, "gpt-5-codex");

    assert.throws(() => parseLoopOptions("spec", []), /spec requires a description/);
    assert.throws(() => parseLoopOptions("build", ["--agent", "wat"]), /--agent must be one of/);
  });
});

test("parseLoopOptions and doctor options respect config defaults", async () => {
  await withTempCwd(async (workspace) => {
    runInit([]);

    const config = {
      agent: "claude",
      model: "sonnet",
      build: {
        maxIterations: 7,
      },
      doctor: {
        agentBinary: "claude",
      },
    };

    const build = parseLoopOptions("build", [], config);
    assert.equal(build.agent, "claude");
    assert.equal(build.model, "sonnet");
    assert.equal(build.maxIterations, 7);

    const doctor = parseDoctorOptions([], config);
    assert.deepEqual(doctor, { agent: "claude", agentBinary: "claude" });
  });
});

test("parseLoopOptions validates values and prompt file presence", async () => {
  await withTempCwd(async () => {
    assert.throws(() => parseLoopOptions("build", ["--max-iterations", "-1"]), /non-negative integer/);
    assert.throws(() => parseLoopOptions("build", ["--model"]), /requires a value/);
    assert.throws(() => parseLoopOptions("build", ["--unknown"]), /Unknown option/);
  });
});

test("parseDoctorOptions parses codex-binary and rejects unknown flags", () => {
  assert.deepEqual(parseDoctorOptions(["--agent", "claude", "--agent-binary", "claude"]), { agent: "claude", agentBinary: "claude" });
  assert.throws(() => parseDoctorOptions(["--wat"]), /Unknown option for doctor/);
  assert.throws(() => parseDoctorOptions(["--agent", "wat"]), /--agent must be one of/);
});

test("nextValue throws when flag value is missing", () => {
  assert.throws(() => nextValue([], 0, "--model"), /requires a value/);
});

test("printStatus shows active loop, context, and history", async () => {
  await withTempCwd(async (workspace) => {
    saveState({
      active: true,
      mode: "build",
      iteration: 2,
      maxIterations: 5,
      startedAt: new Date(Date.now() - 2000).toISOString(),
      promptFile: join(workspace, "PROMPT_build.md"),
      model: "gpt-5-codex",
    }, workspace);
    saveContext("fix parser first", workspace);
    saveHistory({
      iterations: [
        { iteration: 1, mode: "plan", durationMs: 1000, exitCode: 0, completionDetected: false },
      ],
    }, workspace);

    const capture = captureConsole();
    try {
      printStatus();
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, /Active loop/);
    assert.match(output, /fix parser first/);
    assert.match(output, /Recent iterations/);
  });
});

test("main handles help, version, add-context, clear-context, bootstrap/spec/doctor dispatch, and unknown commands", async () => {
  await withTempCwd(async () => {
    runInit([]);
    const dispatched = [];
    const doctorCalls = [];

    const capture = captureConsole();
    try {
      await main(["--help"]);
      await main(["--version"]);
      await main(["add-context", "First note"]);
      await main(["add-context", "Second note"]);
      await main(["clear-context"]);
      await main(["bootstrap"], {
        async runLoopImpl(options) {
          dispatched.push(options);
        },
      });
      await main(["spec", "Add", "CSV", "export"], {
        async runLoopImpl(options) {
          dispatched.push(options);
        },
      });
      await main(["doctor", "--agent", "claude", "--agent-binary", "claude"], {
        async runDoctorImpl(options) {
          doctorCalls.push(options);
        },
      });
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, new RegExp(escapeForRegex(HELP_TEXT.slice(0, 20))));
    assert.match(output, /0\.1\.1/);
    assert.match(output, /Saved context/);
    assert.match(output, /Cleared pending context/);
    assert.equal(dispatched.length, 2);
    assert.equal(dispatched[0].mode, "bootstrap");
    assert.equal(dispatched[0].maxIterations, 1);
    assert.equal(dispatched[1].mode, "spec");
    assert.equal(dispatched[1].taskDescription, "Add CSV export");
    assert.deepEqual(doctorCalls, [{ agent: "claude", agentBinary: "claude" }]);

    assert.rejects(() => main(["wat"]), /Unknown command/);
  });
});

test("config command sets, gets, lists, unsets, and influences main defaults", async () => {
  await withTempCwd(async (workspace) => {
    runInit([]);

    const capture = captureConsole();
    const dispatched = [];
    try {
      await runConfigCommand(["set", "agent", "claude"]);
      await runConfigCommand(["set", "build.model", "sonnet"]);
      await runConfigCommand(["get", "agent"]);
      await runConfigCommand(["path"]);
      await runConfigCommand(["list"]);
      await main(["build"], {
        async runLoopImpl(options) {
          dispatched.push(options);
        },
      });
      await runConfigCommand(["unset", "build.model"], loadConfig(workspace));
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, /Set agent=claude/);
    assert.match(output, /claude/);
    assert.match(output, new RegExp(escapeForRegex(getConfigPath(workspace))));
    assert.equal(dispatched[0].agent, "claude");
    assert.equal(dispatched[0].model, "sonnet");
    assert.deepEqual(loadConfig(workspace), { agent: "claude" });
  });
});

function escapeForRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
