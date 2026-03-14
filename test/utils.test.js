import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ensureGitIgnoreEntry, formatDuration, getLastNonEmptyLine, hasCompletionPromise, renderPrompt, resolvePromptPath } from "../src/utils.js";
import { withTempCwd } from "./test-helpers.js";

test("getLastNonEmptyLine ignores blank trailing lines", () => {
  assert.equal(getLastNonEmptyLine("hello\nworld\n\n"), "world");
});

test("hasCompletionPromise only matches the final non-empty line", () => {
  assert.equal(hasCompletionPromise("working\n<promise>COMPLETE</promise>\n", "COMPLETE"), true);
  assert.equal(hasCompletionPromise("<promise>COMPLETE</promise>\nstill working", "COMPLETE"), false);
});

test("renderPrompt replaces known placeholders", () => {
  const rendered = renderPrompt("mode={{mode}} token={{completion_token}}", {
    mode: "build",
    completion_token: "COMPLETE",
  });

  assert.equal(rendered, "mode=build token=COMPLETE");
});

test("formatDuration covers seconds, minutes, and hours", () => {
  assert.equal(formatDuration(1500), "2s");
  assert.equal(formatDuration(61_000), "1m 1s");
  assert.equal(formatDuration(3_661_000), "1h 1m 1s");
});

test("resolvePromptPath and ensureGitIgnoreEntry handle missing and existing files", async () => {
  await withTempCwd(async (workspace) => {
    assert.equal(resolvePromptPath("", "PROMPT_build.md"), join(workspace, "PROMPT_build.md"));

    ensureGitIgnoreEntry(".ralph/");
    ensureGitIgnoreEntry("tmp-smoke*");
    ensureGitIgnoreEntry(".ralph/");

    const gitignore = readFileSync(join(workspace, ".gitignore"), "utf8");
    assert.match(gitignore, /\.ralph\//);
    assert.match(gitignore, /tmp-smoke\*/);
  });
});
