import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AGENTS, getAgent } from "../src/agents.js";
import { collectOutput, prepareSpawnRequest, resolveAgentBinary, resolveWindowsCmdShim, runLoop } from "../src/loop.js";
import { getStatePaths, loadContext, loadHistory, loadState, saveContext, saveState } from "../src/state.js";
import { withTempCwd } from "./test-helpers.js";

test("codex agent assembles full-auto and passthrough flags", async () => {
  await withTempCwd(async (workspace) => {
    const invocation = AGENTS.codex.buildInvocation({
      agent: "codex",
      model: "gpt-5-codex",
      dangerouslyBypassApprovalsAndSandbox: false,
      fullAuto: true,
      sandbox: "workspace-write",
      search: true,
      skipGitRepoCheck: true,
      agentArgs: ["--config", "foo=1"],
    }, "", join(workspace, ".ralph", "last-message.txt"));

    assert.deepEqual(invocation.args, [
      "exec",
      "-",
      "--output-last-message",
      join(workspace, ".ralph", "last-message.txt"),
      "--model",
      "gpt-5-codex",
      "--full-auto",
      "--sandbox",
      "workspace-write",
      "--search",
      "--skip-git-repo-check",
      "--config",
      "foo=1",
    ]);
    assert.equal(invocation.stdinText, "");
  });
});

test("codex agent supports dangerous mode", async () => {
  await withTempCwd(async (workspace) => {
    const invocation = AGENTS.codex.buildInvocation({
      agent: "codex",
      model: "",
      dangerouslyBypassApprovalsAndSandbox: true,
      fullAuto: false,
      sandbox: "danger-full-access",
      search: false,
      skipGitRepoCheck: false,
      agentArgs: [],
    }, "", join(workspace, ".ralph", "last-message.txt"));

    assert.match(invocation.args.join(" "), /dangerously-bypass-approvals-and-sandbox/);
    assert.equal(invocation.args.includes("--full-auto"), false);
  });
});

test("claude agent assembles print-mode invocation", () => {
  const invocation = AGENTS.claude.buildInvocation({
    agent: "claude",
    model: "sonnet",
    dangerouslyBypassApprovalsAndSandbox: false,
    fullAuto: true,
    sandbox: "workspace-write",
    search: false,
    skipGitRepoCheck: false,
    agentArgs: ["--verbose"],
  }, "prompt text");

  assert.deepEqual(invocation.args, [
    "-p",
    "prompt text",
    "--model",
    "sonnet",
    "--dangerously-skip-permissions",
    "--verbose",
  ]);
  assert.equal(invocation.stdinText, null);
});

test("resolveAgentBinary respects custom command names and paths", async () => {
  await withTempCwd(async (workspace) => {
    assert.equal(resolveAgentBinary("codex", "codex", workspace), "codex");
    assert.equal(resolveAgentBinary("claude", "claude", workspace), "claude");
    assert.equal(resolveAgentBinary("codex", "tools/codex", workspace), join(workspace, "tools", "codex"));
  });
});

test("agent helpers expose warnings and validation", () => {
  const warnings = AGENTS.claude.getUnsupportedOptionWarnings({
    search: true,
    skipGitRepoCheck: true,
    sandbox: "danger-full-access",
    fullAuto: false,
    dangerouslyBypassApprovalsAndSandbox: false,
  });

  assert.ok(warnings.length >= 3);
  assert.equal(AGENTS.codex.getCompletionText({ stdoutText: "stdout", lastMessageText: "last" }), "last");
  assert.equal(AGENTS.codex.getCompletionText({ stdoutText: "stdout", lastMessageText: "" }), "stdout");
  assert.throws(() => getAgent("wat"), /Unsupported agent/);
});

test("runLoop records a completed iteration and clears state", async () => {
  await withTempCwd(async (workspace) => {
    const promptFile = join(workspace, "PROMPT_build.md");
    writeFileSync(promptFile, "mode={{mode}}\niter={{iteration}}\n{{context}}\n<promise>{{completion_token}}</promise>\n");
    saveContext("Focus on parser tests", workspace);

    let receivedPrompt = "";
    let receivedCommand = "";
    let receivedArgs = [];

    const spawnImpl = (command, args) => {
      receivedCommand = command;
      receivedArgs = args;

      const child = new EventEmitter();
      child.stdin = {
        end(prompt) {
          receivedPrompt = prompt;
        },
      };
      child.kill = () => {};
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();

      setImmediate(() => {
        writeFileSync(getStatePaths(workspace).lastMessageFile, "<promise>DONE</promise>\n");
        child.stdout.emit("end");
        child.stderr.emit("end");
        child.emit("close", 0);
      });

      return child;
    };

    const processRef = new EventEmitter();
    processRef.cwd = () => workspace;
    processRef.exit = () => {
      throw new Error("exit should not be called");
    };

    await runLoop({
      cwd: workspace,
      agent: "codex",
      mode: "build",
      promptFile,
      maxIterations: 5,
      model: "gpt-5-codex",
      completionToken: "DONE",
      sandbox: "workspace-write",
      fullAuto: true,
      dangerouslyBypassApprovalsAndSandbox: false,
      search: false,
      skipGitRepoCheck: false,
      agentBinary: "codex",
      agentArgs: [],
    }, { spawnImpl, processRef });

    assert.equal(receivedCommand, "codex");
    assert.match(receivedArgs.join(" "), /--output-last-message/);
    assert.match(receivedPrompt, /Focus on parser tests/);
    assert.equal(loadState(workspace), null);
    assert.equal(loadContext(workspace), "");
    assert.equal(loadHistory(workspace).iterations.length, 1);
    assert.equal(loadHistory(workspace).iterations[0].completionDetected, true);
  });
});

test("runLoop stops at max iterations when completion is missing", async () => {
  await withTempCwd(async (workspace) => {
    const promptFile = join(workspace, "PROMPT_plan.md");
    writeFileSync(promptFile, "plan iteration {{iteration}}\n{{context}}\n");

    const spawnImpl = () => {
      const child = new EventEmitter();
      child.stdin = { end() {} };
      child.kill = () => {};
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();

      setImmediate(() => {
        writeFileSync(getStatePaths(workspace).lastMessageFile, "still working\n");
        child.stdout.emit("end");
        child.stderr.emit("end");
        child.emit("close", 0);
      });

      return child;
    };

    const processRef = new EventEmitter();
    processRef.cwd = () => workspace;
    processRef.exit = () => {
      throw new Error("exit should not be called");
    };

    await runLoop({
      cwd: workspace,
      agent: "codex",
      mode: "plan",
      promptFile,
      maxIterations: 1,
      model: "",
      completionToken: "COMPLETE",
      sandbox: "workspace-write",
      fullAuto: true,
      dangerouslyBypassApprovalsAndSandbox: false,
      search: false,
      skipGitRepoCheck: false,
      agentBinary: "codex",
      agentArgs: [],
    }, { spawnImpl, processRef });

    assert.equal(loadState(workspace), null);
    assert.equal(loadHistory(workspace).iterations.length, 1);
    assert.equal(loadHistory(workspace).iterations[0].completionDetected, false);
  });
});

test("runLoop rejects when a prior loop is marked active", async () => {
  await withTempCwd(async (workspace) => {
    saveState({ active: true }, workspace);
    const promptFile = join(workspace, "PROMPT_build.md");
    writeFileSync(promptFile, "noop");

    await assert.rejects(() => runLoop({
      cwd: workspace,
      agent: "codex",
      mode: "build",
      promptFile,
      maxIterations: 1,
      model: "",
      completionToken: "COMPLETE",
      sandbox: "workspace-write",
      fullAuto: true,
      dangerouslyBypassApprovalsAndSandbox: false,
      search: false,
      skipGitRepoCheck: false,
      agentBinary: "codex",
      agentArgs: [],
    }), /already active/);
  });
});

test("runLoop supports claude-style completion from stdout", async () => {
  await withTempCwd(async (workspace) => {
    const promptFile = join(workspace, "PROMPT_build.md");
    writeFileSync(promptFile, "task={{task_description}}\n");

    let receivedCommand = "";
    let receivedArgs = [];

    const spawnImpl = (command, args) => {
      receivedCommand = command;
      receivedArgs = args;

      const child = new EventEmitter();
      child.stdin = { end() {} };
      child.kill = () => {};
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();

      setImmediate(() => {
        child.stdout.emit("data", "Done.\n<promise>COMPLETE</promise>\n");
        child.stdout.emit("end");
        child.stderr.emit("end");
        child.emit("close", 0);
      });

      return child;
    };

    const processRef = new EventEmitter();
    processRef.cwd = () => workspace;
    processRef.exit = () => {
      throw new Error("exit should not be called");
    };
    processRef.stdout = { write() {} };
    processRef.stderr = { write() {} };

    await runLoop({
      cwd: workspace,
      agent: "claude",
      mode: "build",
      promptFile,
      maxIterations: 1,
      model: "sonnet",
      completionToken: "COMPLETE",
      sandbox: "workspace-write",
      fullAuto: true,
      dangerouslyBypassApprovalsAndSandbox: false,
      search: false,
      skipGitRepoCheck: false,
      agentBinary: "claude",
      agentArgs: [],
      taskDescription: "Ship the feature",
    }, { spawnImpl, processRef });

    assert.equal(receivedCommand, "claude");
    assert.match(receivedArgs.join(" "), /--dangerously-skip-permissions/);
    assert.equal(loadHistory(workspace).iterations[0].agent, "claude");
    assert.equal(loadHistory(workspace).iterations[0].completionDetected, true);
  });
});

test("resolveWindowsCmdShim unwraps npm-style cmd shims", async () => {
  await withTempCwd(async (workspace) => {
    const shimDir = join(workspace, "shim");
    const scriptPath = join(shimDir, "node_modules", "@openai", "codex", "bin");
    mkdirSync(scriptPath, { recursive: true });
    writeFileSync(join(scriptPath, "codex.js"), "console.log('shim');\n");
    writeFileSync(join(shimDir, "node.exe"), "");
    const shimPath = join(shimDir, "codex.cmd");
    writeFileSync(shimPath, [
      "@ECHO off",
      "IF EXIST \"%dp0%\\node.exe\" (",
      "  SET \"_prog=%dp0%\\node.exe\"",
      ") ELSE (",
      "  SET \"_prog=node\"",
      ")",
      "endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*",
      "",
    ].join("\r\n"));

    const resolved = resolveWindowsCmdShim(shimPath, workspace, process.env);

    assert.deepEqual(resolved, {
      commandPath: shimPath,
      nodeBinary: join(shimDir, "node.exe"),
      scriptPath: join(scriptPath, "codex.js"),
    });
  });
});

test("prepareSpawnRequest routes Windows cmd shims through node", async () => {
  await withTempCwd(async (workspace) => {
    const shimDir = join(workspace, "shim");
    const scriptPath = join(shimDir, "node_modules", "@openai", "codex", "bin");
    mkdirSync(scriptPath, { recursive: true });
    writeFileSync(join(scriptPath, "codex.js"), "console.log('shim');\n");
    writeFileSync(join(shimDir, "node.exe"), "");
    const shimPath = join(shimDir, "codex.cmd");
    writeFileSync(shimPath, [
      "@ECHO off",
      "IF EXIST \"%dp0%\\node.exe\" (",
      "  SET \"_prog=%dp0%\\node.exe\"",
      ") ELSE (",
      "  SET \"_prog=node\"",
      ")",
      "endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*",
      "",
    ].join("\r\n"));

    const spawnRequest = prepareSpawnRequest({
      command: shimPath,
      args: ["exec", "-", "--model", "gpt-5-codex"],
      cwd: workspace,
      processRef: { platform: "win32", env: process.env },
    });

    assert.equal(spawnRequest.command, join(shimDir, "node.exe"));
    assert.deepEqual(spawnRequest.args, [
      join(scriptPath, "codex.js"),
      "exec",
      "-",
      "--model",
      "gpt-5-codex",
    ]);
    assert.deepEqual(spawnRequest.options, {
      cwd: workspace,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });
  });
});

test("runLoop handles SIGINT by killing child and clearing state", async () => {
  await withTempCwd(async (workspace) => {
    const promptFile = join(workspace, "PROMPT_build.md");
    writeFileSync(promptFile, "noop\n");

    let killedWith = "";
    let exitCode = null;

    const spawnImpl = () => {
      const child = new EventEmitter();
      child.stdin = { end() {} };
      child.kill = (signal) => {
        killedWith = signal;
        setImmediate(() => {
          child.stdout.emit("end");
          child.stderr.emit("end");
          child.emit("close", 130);
        });
      };
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      return child;
    };

    const processRef = new EventEmitter();
    processRef.cwd = () => workspace;
    processRef.exit = (code) => {
      exitCode = code;
    };

    const runPromise = runLoop({
      cwd: workspace,
      agent: "codex",
      mode: "build",
      promptFile,
      maxIterations: 1,
      model: "",
      completionToken: "COMPLETE",
      sandbox: "workspace-write",
      fullAuto: true,
      dangerouslyBypassApprovalsAndSandbox: false,
      search: false,
      skipGitRepoCheck: false,
      agentBinary: "codex",
      agentArgs: [],
    }, { spawnImpl, processRef });

    setImmediate(() => processRef.emit("SIGINT"));

    await runPromise;
    assert.equal(killedWith, "SIGINT");
    assert.equal(exitCode, 130);
    assert.equal(loadState(workspace), null);
  });
});

test("runLoop clears stale last-message files and prints agent warnings", async () => {
  await withTempCwd(async (workspace) => {
    const promptFile = join(workspace, "PROMPT_build.md");
    writeFileSync(promptFile, "build\n");

    const paths = getStatePaths(workspace);
    mkdirSync(paths.stateDir, { recursive: true });
    writeFileSync(paths.lastMessageFile, "stale");

    const logs = [];
    const consoleRef = { log: (...args) => logs.push(args.join(" ")) };

    const spawnImpl = () => {
      assert.equal(existsSync(paths.lastMessageFile), false);

      const child = new EventEmitter();
      child.stdin = { end() {} };
      child.kill = () => {};
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();

      setImmediate(() => {
        child.stdout.emit("data", "<promise>COMPLETE</promise>\n");
        child.stdout.emit("end");
        child.stderr.emit("end");
        child.emit("close", 0);
      });

      return child;
    };

    const processRef = new EventEmitter();
    processRef.cwd = () => workspace;
    processRef.exit = () => {
      throw new Error("exit should not be called");
    };
    processRef.stdout = { write() {} };
    processRef.stderr = { write() {} };

    await runLoop({
      cwd: workspace,
      agent: "claude",
      mode: "build",
      promptFile,
      maxIterations: 1,
      model: "sonnet",
      completionToken: "COMPLETE",
      sandbox: "danger-full-access",
      fullAuto: false,
      dangerouslyBypassApprovalsAndSandbox: false,
      search: true,
      skipGitRepoCheck: true,
      agentBinary: "claude",
      agentArgs: [],
      taskDescription: "test warning flow",
    }, { spawnImpl, processRef, consoleRef });

    assert.match(logs.join("\n"), /Warning: `--search` is ignored for Claude\./);
    assert.match(logs.join("\n"), /Warning: `--skip-git-repo-check` is ignored for Claude\./);
  });
});

test("collectOutput handles missing streams, stderr chunks, and close-only streams", async () => {
  const processRef = {
    stdout: { write() {} },
    stderr: { write() {} },
  };

  const childNoStreams = {
    stdout: null,
    stderr: null,
  };
  const empty = await collectOutput(childNoStreams, processRef);
  assert.deepEqual(empty, { stdoutText: "", stderrText: "" });

  const childCloseOnly = {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
  };
  const closeOnlyPromise = collectOutput(childCloseOnly, processRef);
  childCloseOnly.stdout.emit("data", "hello");
  childCloseOnly.stderr.emit("data", "problem");
  childCloseOnly.stdout.emit("close");
  childCloseOnly.stderr.emit("close");
  const closeOnly = await closeOnlyPromise;
  assert.equal(closeOnly.stdoutText, "hello");
  assert.equal(closeOnly.stderrText, "problem");
});

test("prepareSpawnRequest uses cmd fallback for non-shim .cmd files", async () => {
  await withTempCwd(async (workspace) => {
    const missingCmd = join(workspace, "missing.cmd");

    const request = prepareSpawnRequest({
      command: missingCmd,
      args: ["--version"],
      cwd: workspace,
      processRef: {
        platform: "win32",
        env: {},
      },
    });

    assert.match(request.command.toLowerCase(), /cmd\.exe$/);
    assert.deepEqual(request.args, ["/d", "/s", "/c", missingCmd, "--version"]);
  });
});

test("resolveWindowsCmdShim returns null for unsupported or malformed shims", async () => {
  await withTempCwd(async (workspace) => {
    assert.equal(resolveWindowsCmdShim("codex", workspace, process.env), null);

    const malformed = join(workspace, "malformed.cmd");
    writeFileSync(malformed, "@echo off\r\necho hello\r\n");
    assert.equal(resolveWindowsCmdShim(malformed, workspace, process.env), null);

    const missingScript = join(workspace, "missing-script.cmd");
    writeFileSync(
      missingScript,
      "endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n",
    );
    assert.equal(resolveWindowsCmdShim(missingScript, workspace, process.env), null);
  });
});
