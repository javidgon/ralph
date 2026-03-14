import { existsSync, readFileSync, rmSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import {
  clearContext,
  clearState,
  ensureStateDir,
  getStatePaths,
  loadContext,
  loadHistory,
  loadState,
  saveHistory,
  saveState,
} from "./state.js";
import { getAgent, resolveAgentBinary } from "./agents.js";
import { formatDuration, hasCompletionPromise, renderPrompt } from "./utils.js";

export async function runLoop(options, deps = {}) {
  const spawnImpl = deps.spawnImpl ?? spawn;
  const processRef = deps.processRef ?? process;
  const consoleRef = deps.consoleRef ?? console;
  const cwd = options.cwd ?? processRef.cwd();
  const paths = getStatePaths(cwd);
  const agent = getAgent(options.agent);

  const existingState = loadState(cwd);
  if (existingState?.active) {
    throw new Error("A Ralph loop is already active. Use `ralph status` or remove .ralph/state.json if it is stale.");
  }

  ensureStateDir(cwd);

  const template = readFileSync(options.promptFile, "utf8");
  const state = {
    active: true,
    agent: options.agent,
    mode: options.mode,
    promptFile: options.promptFile,
    startedAt: new Date().toISOString(),
    iteration: 1,
    maxIterations: options.maxIterations,
    model: options.model || "",
    completionToken: options.completionToken,
    sandbox: options.sandbox,
    search: options.search,
    cwd,
  };

  saveState(state, cwd);

  let child = null;

  const handleSigint = () => {
    if (child) {
      child.kill("SIGINT");
    }

    clearState(cwd);
    consoleRef.log("\nLoop cancelled.");
    processRef.exit(130);
  };

  processRef.on("SIGINT", handleSigint);

  try {
    while (options.maxIterations === 0 || state.iteration <= options.maxIterations) {
      const contextAtStart = loadContext(cwd);
      const contextBlock = contextAtStart
        ? `Additional context for this iteration:\n${contextAtStart}`
        : "No additional context was provided for this iteration.";

      const prompt = renderPrompt(template, {
        mode: state.mode,
        iteration: state.iteration,
        max_iterations: state.maxIterations === 0 ? "unlimited" : state.maxIterations,
        completion_token: state.completionToken,
        task_description: options.taskDescription || "No explicit task description was provided.",
        context: contextBlock,
      });

      if (existsSync(paths.lastMessageFile)) {
        rmSync(paths.lastMessageFile, { force: true });
      }

      consoleRef.log(`\n============================================================`);
      consoleRef.log(`${agent.displayName} ${state.mode} iteration ${state.iteration}${state.maxIterations ? ` / ${state.maxIterations}` : ""}`);
      consoleRef.log(`============================================================`);

      for (const warning of agent.getUnsupportedOptionWarnings(options)) {
        consoleRef.log(`Warning: ${warning}`);
      }

      const startedAt = Date.now();
      const command = resolveAgentBinary(options.agent, options.agentBinary, cwd);
      const invocation = agent.buildInvocation(options, prompt, paths.lastMessageFile);
      const spawnRequest = prepareSpawnRequest({
        command,
        args: invocation.args,
        cwd,
        processRef,
      });

      child = spawnImpl(spawnRequest.command, spawnRequest.args, spawnRequest.options);

      if (invocation.stdinText != null) {
        child.stdin.end(invocation.stdinText);
      } else {
        child.stdin.end();
      }

      const outputPromise = collectOutput(child, processRef);
      const exitCode = await new Promise((resolvePromise, rejectPromise) => {
        child.on("error", rejectPromise);
        child.on("close", resolvePromise);
      });
      const { stdoutText, stderrText } = await outputPromise;

      child = null;

      const durationMs = Date.now() - startedAt;
      const lastMessageText = existsSync(paths.lastMessageFile)
        ? readFileSync(paths.lastMessageFile, "utf8")
        : "";
      const completionText = agent.getCompletionText({ stdoutText, stderrText, lastMessageText });
      const completionDetected = hasCompletionPromise(completionText, state.completionToken);

      const history = loadHistory(cwd);
      history.iterations.push({
        iteration: state.iteration,
        agent: state.agent,
        mode: state.mode,
        startedAt: new Date(startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationMs,
        exitCode,
        completionDetected,
        model: state.model,
        promptFile: options.promptFile,
      });
      saveHistory(history, cwd);

      consoleRef.log(`Iteration ${state.iteration} finished in ${formatDuration(durationMs)} with exit code ${exitCode}.`);

      if (contextAtStart) {
        clearContext(cwd);
      }

      if (completionDetected) {
        consoleRef.log(`Completion detected via <promise>${state.completionToken}</promise>.`);
        clearState(cwd);
        return;
      }

      state.iteration += 1;
      saveState(state, cwd);
    }

    consoleRef.log(`Max iterations reached (${state.maxIterations}).`);
    clearState(cwd);
  } finally {
    processRef.off("SIGINT", handleSigint);
  }
}

export function collectOutput(child, processRef = process) {
  return new Promise((resolvePromise) => {
    let stdoutText = "";
    let stderrText = "";
    let pending = 0;
    let settled = false;

    const maybeResolve = () => {
      if (!settled && pending === 0) {
        settled = true;
        resolvePromise({ stdoutText, stderrText });
      }
    };

    const attach = (stream, target, sink) => {
      if (!stream) {
        return;
      }

      pending += 1;
      stream.on("data", (chunk) => {
        const text = String(chunk);
        if (sink === "stdout") {
          stdoutText += text;
        } else {
          stderrText += text;
        }
        if (target?.write) {
          target.write(text);
        }
      });
      stream.on("end", () => {
        pending -= 1;
        maybeResolve();
      });
      stream.on("close", () => {
        if (pending > 0) {
          pending -= 1;
          maybeResolve();
        }
      });
    };

    attach(child.stdout, processRef.stdout, "stdout");
    attach(child.stderr, processRef.stderr, "stderr");

    if (pending === 0) {
      maybeResolve();
    }
  });
}

export function prepareSpawnRequest({ command, args, cwd, processRef = process }) {
  const options = {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    shell: false,
  };
  const platform = processRef.platform ?? process.platform;

  if (platform !== "win32") {
    return { command, args, options };
  }

  const shim = resolveWindowsCmdShim(command, cwd, processRef.env);
  if (shim) {
    return {
      command: shim.nodeBinary,
      args: [shim.scriptPath, ...args],
      options,
    };
  }

  if (/\.(cmd|bat)$/i.test(command)) {
    return {
      command: processRef.env?.ComSpec ?? processRef.env?.COMSPEC ?? process.env.ComSpec ?? process.env.COMSPEC ?? "cmd.exe",
      args: ["/d", "/s", "/c", command, ...args],
      options,
    };
  }

  return { command, args, options };
}

export function resolveWindowsCmdShim(command, cwd = process.cwd(), env = process.env) {
  if (!/\.(cmd|bat)$/i.test(command)) {
    return null;
  }

  const commandPath = resolveWindowsCommandPath(command, cwd, env);
  if (!commandPath || !existsSync(commandPath)) {
    return null;
  }

  const shimBody = readFileSync(commandPath, "utf8");
  const scriptMatch = shimBody.match(/"%dp0%\\([^"\r\n]+?\.js)"\s+%\*/i);
  if (!scriptMatch) {
    return null;
  }

  const shimDir = dirname(commandPath);
  const nodeBinary = existsSync(join(shimDir, "node.exe")) ? join(shimDir, "node.exe") : "node";
  const scriptPath = join(shimDir, ...scriptMatch[1].split("\\"));
  if (!existsSync(scriptPath)) {
    return null;
  }

  return {
    commandPath,
    nodeBinary,
    scriptPath,
  };
}

function resolveWindowsCommandPath(command, cwd, env) {
  if (/[\\/]/.test(command) || /^[A-Za-z]:/.test(command)) {
    return resolve(cwd, command);
  }

  const probe = spawnSync("where.exe", [command], {
    cwd,
    env,
    encoding: "utf8",
    windowsHide: true,
  });

  if (probe.status !== 0) {
    return null;
  }

  return probe.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? null;
}

export { resolveAgentBinary };
