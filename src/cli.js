import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { AGENT_IDS } from "./agents.js";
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
} from "./config.js";
import {
  AGENTS_TEMPLATE,
  BOOTSTRAP_PROMPT_TEMPLATE,
  BUILD_PROMPT_TEMPLATE,
  IMPLEMENTATION_PLAN_TEMPLATE,
  PLAN_PROMPT_TEMPLATE,
  SPEC_PROMPT_TEMPLATE,
  SPECS_README_TEMPLATE,
} from "./prompts.js";
import {
  clearContext,
  getStatePaths,
  loadContext,
  loadHistory,
  loadState,
  saveContext,
} from "./state.js";
import { runLoop } from "./loop.js";
import { runDoctor } from "./doctor.js";
import { ensureGitIgnoreEntry, formatDuration } from "./utils.js";

export const HELP_TEXT = `Ralph

Usage:
  ralph init [--force]
  ralph config <list|get|set|unset|path> [args]
  ralph bootstrap [options] [-- <extra agent args>]
  ralph spec [options] <description> [-- <extra agent args>]
  ralph build [options] [-- <extra agent args>]
  ralph plan [options] [-- <extra agent args>]
  ralph doctor [--agent <name>] [--agent-binary <path>]
  ralph status
  ralph add-context <text>
  ralph clear-context
  ralph --help
  ralph --version

Loop options:
  --agent <name>         Agent to run: codex (default) or claude.
  --max-iterations <n>   Stop after n iterations. Default: unlimited.
  --model <name>         Pass a specific model to the selected agent.
  --prompt-file <path>   Override the prompt file. Defaults to the mode-specific prompt file.
  --completion-token <t> Promise token to detect completion. Default: COMPLETE.
  --sandbox <mode>       Codex sandbox mode. Default: workspace-write.
  --no-full-auto         Do not pass the agent's low-friction auto-approval mode.
  --dangerous            Use the selected agent's most permissive execution mode where supported.
  --search               Enable Codex web search where supported.
  --skip-git-repo-check  Allow Codex runs outside a git repository.
  --agent-binary <path>  Override the selected agent executable.

Examples:
  ralph init
  ralph config set agent claude
  ralph config set build.model sonnet
  ralph bootstrap --model gpt-5-codex
  ralph bootstrap --agent claude --model sonnet
  ralph spec "Add CSV export for dashboard reports"
  ralph doctor
  ralph plan --max-iterations 2 --model gpt-5-codex
  ralph build --max-iterations 20 --search
  ralph add-context "Focus on the failing parser tests first"
`;

export async function main(argv, deps = {}) {
  const runLoopImpl = deps.runLoopImpl ?? runLoop;
  const runDoctorImpl = deps.runDoctorImpl ?? runDoctor;
  const config = loadConfig();
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    console.log(HELP_TEXT);
    return;
  }

  if (argv.includes("--version") || argv.includes("-v")) {
    console.log("0.1.1");
    return;
  }

  const [command, ...rest] = argv;

  if (command === "init") {
    runInit(rest);
    return;
  }

  if (command === "status") {
    printStatus();
    return;
  }

  if (command === "config") {
    await runConfigCommand(rest, config);
    return;
  }

  if (command === "doctor") {
    await runDoctorImpl(parseDoctorOptions(rest, config));
    return;
  }

  if (command === "add-context") {
    const text = rest.join(" ").trim();
    if (!text) {
      throw new Error("add-context requires text.");
    }

    const existing = loadContext();
    const nextValue = existing ? `${existing}\n\n${text}` : text;
    saveContext(nextValue);
    console.log(`Saved context to ${getStatePaths().contextFile}`);
    return;
  }

  if (command === "clear-context") {
    clearContext();
    console.log("Cleared pending context.");
    return;
  }

  if (command === "bootstrap" || command === "spec" || command === "build" || command === "plan") {
    const options = parseLoopOptions(command, rest, config);
    await runLoopImpl(options);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

export function runInit(args) {
  const force = args.includes("--force");
  const files = [
    { path: resolve(process.cwd(), "PROMPT_bootstrap.md"), contents: BOOTSTRAP_PROMPT_TEMPLATE },
    { path: resolve(process.cwd(), "PROMPT_spec.md"), contents: SPEC_PROMPT_TEMPLATE },
    { path: resolve(process.cwd(), "PROMPT_build.md"), contents: BUILD_PROMPT_TEMPLATE },
    { path: resolve(process.cwd(), "PROMPT_plan.md"), contents: PLAN_PROMPT_TEMPLATE },
    { path: resolve(process.cwd(), "AGENTS.md"), contents: AGENTS_TEMPLATE },
    { path: resolve(process.cwd(), "IMPLEMENTATION_PLAN.md"), contents: IMPLEMENTATION_PLAN_TEMPLATE },
    { path: resolve(process.cwd(), "specs", "README.md"), contents: SPECS_README_TEMPLATE },
  ];

  mkdirSync(resolve(process.cwd(), "specs"), { recursive: true });

  for (const file of files) {
    if (existsSync(file.path) && !force) {
      continue;
    }

    writeFileSync(file.path, `${file.contents}\n`);
  }

  ensureGitIgnoreEntry(".ralph/");
  console.log("Initialized Ralph in the current directory.");
}

export function parseLoopOptions(mode, args, config = {}) {
  const separatorIndex = args.indexOf("--");
  const ownArgs = separatorIndex === -1 ? args : args.slice(0, separatorIndex);
  const agentArgs = separatorIndex === -1 ? [] : args.slice(separatorIndex + 1);
  const defaults = resolveLoopConfig(config, mode);
  const flagArgs = [];
  const positionalArgs = [];

  const options = {
    mode,
    agent: defaults.agent,
    maxIterations: defaults.maxIterations,
    model: defaults.model,
    promptFile: defaults.promptFile,
    completionToken: defaults.completionToken,
    sandbox: defaults.sandbox,
    fullAuto: defaults.fullAuto,
    dangerouslyBypassApprovalsAndSandbox: defaults.dangerouslyBypassApprovalsAndSandbox,
    search: defaults.search,
    skipGitRepoCheck: defaults.skipGitRepoCheck,
    agentBinary: defaults.agentBinary,
    taskDescription: "",
    agentArgs,
  };

  for (let index = 0; index < ownArgs.length; index += 1) {
    const arg = ownArgs[index];
    if (arg.startsWith("--")) {
      flagArgs.push(arg);
      const expectsValue = ["--agent", "--max-iterations", "--model", "--prompt-file", "--completion-token", "--sandbox", "--agent-binary"].includes(arg);
      if (expectsValue) {
        index += 1;
        flagArgs.push(ownArgs[index]);
      }
    } else {
      positionalArgs.push(arg);
    }
  }

  for (let index = 0; index < flagArgs.length; index += 1) {
    const arg = flagArgs[index];

    switch (arg) {
      case "--agent":
        options.agent = nextValue(flagArgs, ++index, arg);
        break;
      case "--max-iterations":
        options.maxIterations = Number(nextValue(flagArgs, ++index, arg));
        break;
      case "--model":
        options.model = nextValue(flagArgs, ++index, arg);
        break;
      case "--prompt-file":
        options.promptFile = resolvePromptPath(nextValue(flagArgs, ++index, arg));
        break;
      case "--completion-token":
        options.completionToken = nextValue(flagArgs, ++index, arg);
        break;
      case "--sandbox":
        options.sandbox = nextValue(flagArgs, ++index, arg);
        break;
      case "--no-full-auto":
        options.fullAuto = false;
        break;
      case "--dangerous":
        options.dangerouslyBypassApprovalsAndSandbox = true;
        options.fullAuto = false;
        break;
      case "--search":
        options.search = true;
        break;
      case "--skip-git-repo-check":
        options.skipGitRepoCheck = true;
        break;
      case "--agent-binary":
        options.agentBinary = nextValue(flagArgs, ++index, arg);
        break;
      default:
        throw new Error(`Unknown option for ${mode}: ${arg}`);
    }
  }

  options.taskDescription = positionalArgs.join(" ").trim();

  if (!Number.isInteger(options.maxIterations) || options.maxIterations < 0) {
    throw new Error("--max-iterations must be a non-negative integer.");
  }

  if (!AGENT_IDS.includes(options.agent)) {
    throw new Error(`--agent must be one of: ${AGENT_IDS.join(", ")}`);
  }

  if (mode === "spec" && !options.taskDescription) {
    throw new Error("spec requires a description. Example: ralph spec \"Add CSV export\"");
  }

  if (!existsSync(options.promptFile)) {
    throw new Error(`Prompt file not found: ${options.promptFile}. Run \`ralph init\` or pass --prompt-file.`);
  }

  return options;
}

export function nextValue(args, index, flag) {
  const value = args[index];
  if (!value) {
    throw new Error(`${flag} requires a value.`);
  }

  return value;
}

export function printStatus() {
  const state = loadState();
  const history = loadHistory();
  const context = loadContext();

  if (state?.active) {
    const elapsed = formatDuration(Date.now() - Date.parse(state.startedAt));
    console.log("Active loop");
    console.log(`  Agent: ${state.agent ?? "codex"}`);
    console.log(`  Mode: ${state.mode}`);
    console.log(`  Iteration: ${state.iteration}${state.maxIterations ? ` / ${state.maxIterations}` : ""}`);
    console.log(`  Started: ${state.startedAt}`);
    console.log(`  Elapsed: ${elapsed}`);
    console.log(`  Prompt: ${state.promptFile}`);
    if (state.model) {
      console.log(`  Model: ${state.model}`);
    }
  } else {
    console.log("No active loop.");
  }

  if (context) {
    console.log("\nPending context");
    console.log(context);
  }

  if (history.iterations.length > 0) {
    console.log("\nRecent iterations");
    for (const item of history.iterations.slice(-5)) {
      console.log(
        `  #${item.iteration} ${item.mode} ${formatDuration(item.durationMs)} exit=${item.exitCode} complete=${item.completionDetected}`,
      );
    }
  }
}

export function parseDoctorOptions(args, config = {}) {
  const options = resolveDoctorConfig(config);

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    switch (arg) {
      case "--agent":
        options.agent = nextValue(args, ++index, arg);
        break;
      case "--agent-binary":
        options.agentBinary = nextValue(args, ++index, arg);
        break;
      default:
        throw new Error(`Unknown option for doctor: ${arg}`);
    }
  }

  if (!AGENT_IDS.includes(options.agent)) {
    throw new Error(`--agent must be one of: ${AGENT_IDS.join(", ")}`);
  }

  return options;
}

export async function runConfigCommand(args, config = loadConfig()) {
  const [subcommand, ...rest] = args;

  if (!subcommand || subcommand === "list") {
    console.log(JSON.stringify(config, null, 2));
    return;
  }

  if (subcommand === "path") {
    console.log(getConfigPath());
    return;
  }

  if (subcommand === "get") {
    const key = rest[0];
    if (!key) {
      throw new Error("config get requires a key.");
    }
    const value = getConfigValue(config, key);
    if (value === undefined) {
      throw new Error(`config key not found: ${key}`);
    }
    console.log(formatConfigValue(value));
    return;
  }

  if (subcommand === "set") {
    const [key, rawValue] = rest;
    if (!key || rawValue === undefined) {
      throw new Error("config set requires a key and value.");
    }
    if (!validateConfigKey(key)) {
      throw new Error(`invalid config key: ${key}`);
    }
    const nextConfig = setConfigValue(config, key, parseConfigValue(rawValue));
    saveConfig(nextConfig);
    console.log(`Set ${key}=${formatConfigValue(getConfigValue(nextConfig, key))}`);
    return;
  }

  if (subcommand === "unset") {
    const [key] = rest;
    if (!key) {
      throw new Error("config unset requires a key.");
    }
    if (!validateConfigKey(key)) {
      throw new Error(`invalid config key: ${key}`);
    }
    const nextConfig = unsetConfigValue(config, key);
    saveConfig(nextConfig);
    console.log(`Unset ${key}`);
    return;
  }

  throw new Error(`Unknown config command: ${subcommand}`);
}
