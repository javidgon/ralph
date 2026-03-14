import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runDoctor } from "../src/doctor.js";
import { saveContext, saveState } from "../src/state.js";
import { captureConsole, withTempCwd } from "./test-helpers.js";

test("doctor reports failing and warning setup issues", async () => {
  await withTempCwd(async (workspace) => {
    writeFileSync(join(workspace, ".gitignore"), ".ralph/\n");
    writeFileSync(join(workspace, "package.json"), JSON.stringify({ name: "demo", scripts: { test: "node --test" } }, null, 2));

    const capture = captureConsole();
    const processRef = { cwd: () => workspace, exitCode: 0 };

    try {
      const result = await runDoctor({}, {
        consoleRef: console,
        processRef,
        commandExistsImpl: () => false,
      });

      assert.equal(result.failures, 1);
      assert.ok(result.warnings > 0);
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, /Ralph Doctor/);
    assert.match(output, /Agent: Codex/);
    assert.match(output, /Codex CLI/);
    assert.match(output, /\[fail\]/);
    assert.equal(processRef.exitCode, 1);
  });
});

test("doctor reports healthy setup and active state warnings", async () => {
  await withTempCwd(async (workspace) => {
    for (const file of [
      "AGENTS.md",
      "PROMPT_bootstrap.md",
      "PROMPT_spec.md",
      "PROMPT_plan.md",
      "PROMPT_build.md",
      "IMPLEMENTATION_PLAN.md",
      ".gitignore",
    ]) {
      const contents = file === ".gitignore"
        ? ".ralph/\n"
        : file === "IMPLEMENTATION_PLAN.md"
          ? "# Plan\n- [x] done\n"
          : "# ok\n";
      writeFileSync(join(workspace, file), contents);
    }

    writeFileSync(join(workspace, "package.json"), JSON.stringify({
      name: "demo",
      scripts: {
        test: "node --test",
        lint: "eslint .",
      },
    }, null, 2));
    const specsDir = join(workspace, "specs");
    mkdirSync(specsDir, { recursive: true });
    writeFileSync(join(specsDir, "feature.md"), "# feature\n");
    mkdirSync(join(workspace, ".git"), { recursive: true });

    saveState({ active: true, iteration: 2 }, workspace);
    saveContext("queued hint", workspace);

    const capture = captureConsole();
    const processRef = { cwd: () => workspace, exitCode: 0 };

    try {
      const result = await runDoctor({ agent: "claude", agentBinary: "claude" }, {
        consoleRef: console,
        processRef,
        commandExistsImpl: () => true,
      });

      assert.equal(result.failures, 0);
      assert.ok(result.warnings >= 1);
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, /Agent: Claude Code/);
    assert.match(output, /\[ok\] Claude Code CLI/);
    assert.match(output, /active loop is recorded/i);
    assert.equal(processRef.exitCode, 0);
  });
});

test("doctor reports fully ready setup with no warnings", async () => {
  await withTempCwd(async (workspace) => {
    for (const file of [
      "AGENTS.md",
      "PROMPT_bootstrap.md",
      "PROMPT_spec.md",
      "PROMPT_plan.md",
      "PROMPT_build.md",
      "IMPLEMENTATION_PLAN.md",
      ".gitignore",
    ]) {
      const contents = file === ".gitignore" ? ".ralph/\n" : "# ok\n";
      writeFileSync(join(workspace, file), contents);
    }

    writeFileSync(join(workspace, "package.json"), JSON.stringify({
      name: "demo",
      scripts: {
        test: "node --test",
        lint: "eslint .",
      },
    }, null, 2));
    mkdirSync(join(workspace, "specs"), { recursive: true });
    writeFileSync(join(workspace, "specs", "feature.md"), "# feature\n");
    mkdirSync(join(workspace, ".git"), { recursive: true });

    const capture = captureConsole();
    const processRef = { cwd: () => workspace, exitCode: 0 };
    try {
      const result = await runDoctor({ agent: "codex", agentBinary: "codex" }, {
        consoleRef: console,
        processRef,
        commandExistsImpl: () => true,
      });
      assert.equal(result.failures, 0);
      assert.equal(result.warnings, 0);
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, /Recommended next step: run `ralph bootstrap`, then `ralph spec`, then `ralph plan`\./);
    assert.equal(processRef.exitCode, 0);
  });
});

test("doctor warns for missing gitignore, empty specs, and missing package scripts", async () => {
  await withTempCwd(async (workspace) => {
    for (const file of [
      "AGENTS.md",
      "PROMPT_bootstrap.md",
      "PROMPT_spec.md",
      "PROMPT_plan.md",
      "PROMPT_build.md",
      "IMPLEMENTATION_PLAN.md",
    ]) {
      writeFileSync(join(workspace, file), "# ok\n");
    }

    mkdirSync(join(workspace, "specs"), { recursive: true });
    writeFileSync(join(workspace, "specs", "README.md"), "# specs\n");

    const capture = captureConsole();
    const processRef = { cwd: () => workspace, exitCode: 0 };
    try {
      const result = await runDoctor({ agent: "codex", agentBinary: "codex" }, {
        consoleRef: console,
        processRef,
        commandExistsImpl: () => true,
      });
      assert.equal(result.failures, 0);
      assert.ok(result.warnings >= 3);
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, /No feature spec files found under `specs\/`/);
    assert.match(output, /`\.gitignore` is missing/);
    assert.match(output, /No `package\.json` found/);
  });
});

test("doctor warns for invalid package.json and queued context", async () => {
  await withTempCwd(async (workspace) => {
    for (const file of [
      "AGENTS.md",
      "PROMPT_bootstrap.md",
      "PROMPT_spec.md",
      "PROMPT_plan.md",
      "PROMPT_build.md",
      "IMPLEMENTATION_PLAN.md",
      ".gitignore",
    ]) {
      const contents = file === ".gitignore" ? ".ralph/\n" : "# ok\n";
      writeFileSync(join(workspace, file), contents);
    }

    mkdirSync(join(workspace, "specs"), { recursive: true });
    writeFileSync(join(workspace, "specs", "feature.md"), "# feature\n");
    writeFileSync(join(workspace, "package.json"), "{ not-json");
    saveContext("queued context", workspace);

    const capture = captureConsole();
    const processRef = { cwd: () => workspace, exitCode: 0 };
    try {
      const result = await runDoctor({ agent: "claude", agentBinary: "claude" }, {
        consoleRef: console,
        processRef,
        commandExistsImpl: () => true,
      });
      assert.equal(result.failures, 0);
      assert.ok(result.warnings >= 1);
    } finally {
      capture.restore();
    }

    const output = capture.calls.join("\n");
    assert.match(output, /Could not parse `package\.json`\./);
    assert.match(output, /queued context exists in `\.ralph\/context\.md`\./);
  });
});
