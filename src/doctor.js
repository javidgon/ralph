import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { getAgent, resolveAgentBinary } from "./agents.js";
import { getStatePaths, loadContext, loadState } from "./state.js";

export async function runDoctor(options = {}, deps = {}) {
  const cwd = options.cwd ?? deps.processRef?.cwd?.() ?? process.cwd();
  const consoleRef = deps.consoleRef ?? console;
  const processRef = deps.processRef ?? process;
  const commandExistsImpl = deps.commandExistsImpl ?? commandExists;
  const checks = [];
  const statePaths = getStatePaths(cwd);
  const agent = getAgent(options.agent ?? "codex");
  const agentBinary = resolveAgentBinary(agent.id, options.agentBinary || "", cwd);

  checks.push(checkAgent(agent, agentBinary, cwd, commandExistsImpl));
  checks.push(checkFile(cwd, "AGENTS.md", "Core operational file"));
  checks.push(checkFile(cwd, "PROMPT_bootstrap.md", "Bootstrap prompt"));
  checks.push(checkFile(cwd, "PROMPT_spec.md", "Spec-generation prompt"));
  checks.push(checkFile(cwd, "PROMPT_plan.md", "Planning prompt"));
  checks.push(checkFile(cwd, "PROMPT_build.md", "Build prompt"));
  checks.push(checkSpecs(cwd));
  checks.push(checkImplementationPlan(cwd));
  checks.push(checkGitignore(cwd));
  checks.push(checkGitRepository(cwd, agent.id));
  checks.push(checkPackageScripts(cwd));
  checks.push(checkLoopState(cwd, statePaths));

  const failures = checks.filter((check) => check.status === "fail").length;
  const warnings = checks.filter((check) => check.status === "warn").length;

  consoleRef.log("Ralph Doctor");
  consoleRef.log(`Workspace: ${cwd}`);
  consoleRef.log(`Agent: ${agent.displayName}`);
  consoleRef.log("");

  for (const check of checks) {
    consoleRef.log(`${statusLabel(check.status)} ${check.name}: ${check.message}`);
  }

  consoleRef.log("");
  consoleRef.log(`Summary: ${checks.length - failures - warnings} ok, ${warnings} warning, ${failures} failing`);

  if (failures > 0) {
    consoleRef.log("Recommended next step: fix the failing setup issues before running bootstrap, spec, plan, or build.");
  } else if (warnings > 0) {
    consoleRef.log("Recommended next step: setup is usable, but you should review the warnings.");
  } else {
    consoleRef.log("Recommended next step: run `ralph bootstrap`, then `ralph spec`, then `ralph plan`.");
  }

  processRef.exitCode = failures > 0 ? 1 : 0;
  return { checks, failures, warnings };
}

function statusLabel(status) {
  if (status === "ok") return "[ok]";
  if (status === "warn") return "[warn]";
  return "[fail]";
}

function checkAgent(agent, agentBinary, cwd, commandExistsImpl) {
  const available = commandExistsImpl(agentBinary, cwd);
  return {
    name: `${agent.displayName} CLI`,
    status: available ? "ok" : "fail",
    message: available
      ? `Found executable \`${agentBinary}\``
      : `Could not find executable \`${agentBinary}\`. Install ${agent.displayName} or pass --agent-binary.`,
  };
}

function checkFile(cwd, relativePath, description) {
  const fullPath = join(cwd, relativePath);
  return {
    name: description,
    status: existsSync(fullPath) ? "ok" : "warn",
    message: existsSync(fullPath) ? `${relativePath} exists` : `${relativePath} is missing. Run \`ralph init\` if this repository is not initialized.`,
  };
}

function checkSpecs(cwd) {
  const specsDir = join(cwd, "specs");
  if (!existsSync(specsDir)) {
    return {
      name: "Specs",
      status: "warn",
      message: "`specs/` is missing. Run `ralph init` and then `ralph spec`.",
    };
  }

  const specFiles = readdirSync(specsDir).filter((file) => file.endsWith(".md") && file.toLowerCase() !== "readme.md");
  if (specFiles.length === 0) {
    return {
      name: "Specs",
      status: "warn",
      message: "No feature spec files found under `specs/`. Run `ralph spec \"<feature>\"`.",
    };
  }

  return {
    name: "Specs",
    status: "ok",
    message: `Found ${specFiles.length} spec file(s) under \`specs/\``,
  };
}

function checkImplementationPlan(cwd) {
  const planPath = join(cwd, "IMPLEMENTATION_PLAN.md");
  if (!existsSync(planPath)) {
    return {
      name: "Implementation plan",
      status: "warn",
      message: "`IMPLEMENTATION_PLAN.md` is missing. Run `ralph plan` after specs are ready.",
    };
  }

  const content = readFileSync(planPath, "utf8");
  const looksEmpty = /Replace this with the concrete outcome|Replace this item with the highest-priority task/.test(content);
  return {
    name: "Implementation plan",
    status: looksEmpty ? "warn" : "ok",
    message: looksEmpty ? "`IMPLEMENTATION_PLAN.md` still looks like a template. Run `ralph plan`." : "`IMPLEMENTATION_PLAN.md` exists and is not the scaffold template.",
  };
}

function checkGitignore(cwd) {
  const gitignorePath = join(cwd, ".gitignore");
  if (!existsSync(gitignorePath)) {
    return {
      name: "Gitignore",
      status: "warn",
      message: "`.gitignore` is missing. Add `.ralph/` so loop state stays untracked.",
    };
  }

  const content = readFileSync(gitignorePath, "utf8");
  return {
    name: "Gitignore",
    status: content.includes(".ralph/") ? "ok" : "warn",
    message: content.includes(".ralph/") ? "`.gitignore` excludes `.ralph/`." : "`.gitignore` does not exclude `.ralph/`.",
  };
}

function checkGitRepository(cwd, agentId) {
  const gitFound = existsSync(join(cwd, ".git"));
  const message = gitFound
    ? "Git repository detected."
    : agentId === "codex"
      ? "No `.git` directory detected. Codex may need `--skip-git-repo-check`."
      : "No `.git` directory detected. Some agent workflows may behave better inside a git repository.";

  return {
    name: "Git repository",
    status: gitFound ? "ok" : "warn",
    message,
  };
}

function checkPackageScripts(cwd) {
  const packageJsonPath = join(cwd, "package.json");
  if (!existsSync(packageJsonPath)) {
    return {
      name: "Package scripts",
      status: "warn",
      message: "No `package.json` found. Doctor cannot infer npm-based test or lint scripts.",
    };
  }

  try {
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));
    const scripts = packageJson.scripts ?? {};
    const found = ["test", "lint", "typecheck", "build"].filter((name) => typeof scripts[name] === "string");

    return {
      name: "Package scripts",
      status: found.length > 0 ? "ok" : "warn",
      message: found.length > 0 ? `Detected scripts: ${found.join(", ")}` : "No common scripts (`test`, `lint`, `typecheck`, `build`) found in package.json.",
    };
  } catch {
    return {
      name: "Package scripts",
      status: "warn",
      message: "Could not parse `package.json`.",
    };
  }
}

function checkLoopState(cwd, statePaths) {
  const state = loadState(cwd);
  const context = loadContext(cwd);

  if (state?.active) {
    return {
      name: "Loop state",
      status: "warn",
      message: `An active loop is recorded in \`${statePaths.stateFile}\` at iteration ${state.iteration}.`,
    };
  }

  if (context) {
    return {
      name: "Loop state",
      status: "warn",
      message: "No active loop, but queued context exists in `.ralph/context.md`.",
    };
  }

  return {
    name: "Loop state",
    status: "ok",
    message: "No active loop or queued context detected.",
  };
}

function commandExists(command, cwd) {
  if (!command) {
    return false;
  }

  if (/[\\/]/.test(command) || /^[A-Za-z]:/.test(command)) {
    return existsSync(resolve(cwd, command));
  }

  const isWindows = process.platform === "win32";
  const probe = spawnSync(isWindows ? "where" : "which", [command], {
    cwd,
    stdio: "ignore",
    shell: false,
  });

  return probe.status === 0;
}
