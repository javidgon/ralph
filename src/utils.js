import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export function getLastNonEmptyLine(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.at(-1) ?? "";
}

export function hasCompletionPromise(text, token) {
  return getLastNonEmptyLine(text) === `<promise>${token}</promise>`;
}

export function formatDuration(durationMs) {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const hours = Math.floor(minutes / 60);

  if (hours > 0) {
    return `${hours}h ${minutes % 60}m ${seconds}s`;
  }

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
}

export function resolvePromptPath(pathValue, fallbackName) {
  return resolve(process.cwd(), pathValue || fallbackName);
}

export function renderPrompt(template, variables) {
  return template.replace(/\{\{([a-z_]+)\}\}/g, (_match, key) => {
    return Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : "";
  });
}

export function ensureGitIgnoreEntry(entry) {
  const path = resolve(process.cwd(), ".gitignore");

  if (!existsSync(path)) {
    writeFileSync(path, `${entry}\n`);
    return;
  }

  const contents = readFileSync(path, "utf8");
  const lines = contents.split(/\r?\n/);

  if (!lines.includes(entry)) {
    const prefix = contents.endsWith("\n") || contents.length === 0 ? "" : "\n";
    appendFileSync(path, `${prefix}${entry}\n`);
  }
}
