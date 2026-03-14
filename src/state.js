import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function getStatePaths(cwd = process.cwd()) {
  const stateDir = join(cwd, ".ralph");
  return {
    stateDir,
    stateFile: join(stateDir, "state.json"),
    historyFile: join(stateDir, "history.json"),
    contextFile: join(stateDir, "context.md"),
    lastMessageFile: join(stateDir, "last-message.txt"),
  };
}

export function ensureStateDir(cwd = process.cwd()) {
  const { stateDir } = getStatePaths(cwd);
  if (!existsSync(stateDir)) {
    mkdirSync(stateDir, { recursive: true });
  }
}

export function readJson(path, fallback) {
  if (!existsSync(path)) {
    return fallback;
  }

  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJson(path, value) {
  ensureStateDir();
  writeFileSync(path, JSON.stringify(value, null, 2));
}

export function loadState(cwd = process.cwd()) {
  const { stateFile } = getStatePaths(cwd);
  return readJson(stateFile, null);
}

export function saveState(state, cwd = process.cwd()) {
  const { stateFile } = getStatePaths(cwd);
  writeJson(stateFile, state);
}

export function clearState(cwd = process.cwd()) {
  const { stateFile } = getStatePaths(cwd);
  if (existsSync(stateFile)) {
    rmSync(stateFile, { force: true });
  }
}

export function loadHistory(cwd = process.cwd()) {
  const { historyFile } = getStatePaths(cwd);
  return readJson(historyFile, { iterations: [] });
}

export function saveHistory(history, cwd = process.cwd()) {
  const { historyFile } = getStatePaths(cwd);
  writeJson(historyFile, history);
}

export function loadContext(cwd = process.cwd()) {
  const { contextFile } = getStatePaths(cwd);
  if (!existsSync(contextFile)) {
    return "";
  }

  return readFileSync(contextFile, "utf8").trim();
}

export function saveContext(text, cwd = process.cwd()) {
  ensureStateDir(cwd);
  const { contextFile } = getStatePaths(cwd);
  writeFileSync(contextFile, text.trim() ? `${text.trim()}\n` : "");
}

export function clearContext(cwd = process.cwd()) {
  const { contextFile } = getStatePaths(cwd);
  if (existsSync(contextFile)) {
    rmSync(contextFile, { force: true });
  }
}
