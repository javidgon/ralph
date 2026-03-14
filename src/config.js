import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureStateDir, getStatePaths, readJson } from "./state.js";
import { resolvePromptPath } from "./utils.js";

export const LOOP_CONFIG_KEYS = [
  "agent",
  "model",
  "maxIterations",
  "promptFile",
  "completionToken",
  "sandbox",
  "fullAuto",
  "dangerouslyBypassApprovalsAndSandbox",
  "search",
  "skipGitRepoCheck",
  "agentBinary",
];

export const DOCTOR_CONFIG_KEYS = ["agent", "agentBinary"];
export const MODE_NAMES = ["bootstrap", "spec", "plan", "build", "doctor"];

export function getConfigPath(cwd = process.cwd()) {
  return join(getStatePaths(cwd).stateDir, "config.json");
}

export function loadConfig(cwd = process.cwd()) {
  return readJson(getConfigPath(cwd), {});
}

export function saveConfig(config, cwd = process.cwd()) {
  ensureStateDir(cwd);
  const nextConfig = config ?? {};
  if (Object.keys(nextConfig).length === 0) {
    if (existsSync(getConfigPath(cwd))) {
      rmSync(getConfigPath(cwd), { force: true });
    }
    return;
  }

  writeFileSync(getConfigPath(cwd), `${JSON.stringify(nextConfig, null, 2)}\n`);
}

export function getConfigValue(config, key) {
  const parts = key.split(".");
  let current = config;
  for (const part of parts) {
    if (!isPlainObject(current) || !(part in current)) {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

export function setConfigValue(config, key, value) {
  const nextConfig = structuredClone(config);
  const parts = key.split(".");
  let current = nextConfig;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index];
    if (!isPlainObject(current[part])) {
      current[part] = {};
    }
    current = current[part];
  }
  current[parts.at(-1)] = value;
  return nextConfig;
}

export function unsetConfigValue(config, key) {
  const nextConfig = structuredClone(config);
  const parts = key.split(".");
  let current = nextConfig;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index];
    if (!isPlainObject(current[part])) {
      return nextConfig;
    }
    current = current[part];
  }

  delete current[parts.at(-1)];
  cleanupEmptyParents(nextConfig, parts);
  return nextConfig;
}

export function parseConfigValue(rawValue) {
  if (rawValue === "true") return true;
  if (rawValue === "false") return false;
  if (rawValue === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(rawValue)) return Number(rawValue);
  return rawValue;
}

export function validateConfigKey(key) {
  const parts = key.split(".");
  if (parts.length === 1) {
    return LOOP_CONFIG_KEYS.includes(parts[0]);
  }

  if (parts.length === 2 && MODE_NAMES.includes(parts[0])) {
    const allowedKeys = parts[0] === "doctor" ? DOCTOR_CONFIG_KEYS : LOOP_CONFIG_KEYS;
    return allowedKeys.includes(parts[1]);
  }

  return false;
}

export function resolveLoopConfig(config, mode) {
  const defaults = {
    agent: "codex",
    model: "",
    maxIterations: mode === "bootstrap" || mode === "spec" ? 1 : 0,
    promptFile: "",
    completionToken: "COMPLETE",
    sandbox: "workspace-write",
    fullAuto: true,
    dangerouslyBypassApprovalsAndSandbox: false,
    search: false,
    skipGitRepoCheck: false,
    agentBinary: "",
  };

  const resolved = { ...defaults };
  applyKeys(resolved, config, LOOP_CONFIG_KEYS);
  applyKeys(resolved, config?.[mode], LOOP_CONFIG_KEYS);
  resolved.promptFile = resolvePromptPath(resolved.promptFile, defaultPromptFileForMode(mode));
  return resolved;
}

export function resolveDoctorConfig(config) {
  const resolved = {
    agent: "codex",
    agentBinary: "",
  };
  applyKeys(resolved, config, DOCTOR_CONFIG_KEYS);
  applyKeys(resolved, config?.doctor, DOCTOR_CONFIG_KEYS);
  return resolved;
}

export function formatConfigValue(value) {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

function defaultPromptFileForMode(mode) {
  if (mode === "bootstrap") return "PROMPT_bootstrap.md";
  if (mode === "spec") return "PROMPT_spec.md";
  if (mode === "build") return "PROMPT_build.md";
  return "PROMPT_plan.md";
}

function applyKeys(target, source, keys) {
  if (!isPlainObject(source)) {
    return;
  }

  for (const key of keys) {
    if (source[key] !== undefined) {
      target[key] = source[key];
    }
  }
}

function cleanupEmptyParents(root, parts) {
  if (parts.length < 2) {
    return;
  }

  let current = root;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index];
    if (!isPlainObject(current[part])) {
      return;
    }

    if (index === parts.length - 2 && Object.keys(current[part]).length === 0) {
      delete current[part];
      return;
    }

    current = current[part];
  }
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
