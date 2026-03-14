import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function makeTempWorkspace(prefix = "ralph-test-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

export async function withTempCwd(fn, prefix) {
  const previousCwd = process.cwd();
  const workspace = makeTempWorkspace(prefix);

  try {
    process.chdir(workspace);
    // Use the canonical cwd path to avoid symlink alias mismatches
    // on platforms like macOS (/var vs /private/var).
    return await fn(process.cwd());
  } finally {
    process.chdir(previousCwd);
    rmSync(workspace, { recursive: true, force: true });
  }
}

export function captureConsole(method = "log") {
  const original = console[method];
  const calls = [];

  console[method] = (...args) => {
    calls.push(args.map((value) => String(value)).join(" "));
  };

  return {
    calls,
    restore() {
      console[method] = original;
    },
  };
}
