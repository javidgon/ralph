export const BUILD_PROMPT_TEMPLATE = `0. Study \`AGENTS.md\`, \`specs/*\`, \`IMPLEMENTATION_PLAN.md\`, and the relevant source files before changing code. Search first. Do not assume functionality is missing just because you have not found it yet.
1. Work on the single highest-priority incomplete item in \`IMPLEMENTATION_PLAN.md\`.
2. Keep scope tight. Finish one coherent slice instead of starting multiple partial changes.
3. Run the narrowest verification that proves the change. If broader checks are cheap, run them too.
4. Update \`IMPLEMENTATION_PLAN.md\` as you learn. Remove stale completed items so the plan stays current.
5. If you discover durable operational guidance, update \`AGENTS.md\` briefly. Keep it operational only. Status notes belong in \`IMPLEMENTATION_PLAN.md\`.
6. When the selected work is complete and verification passes, \`git add -A\`, \`git commit -m "<summary>"\`, and \`git push\` if a remote is configured.
7. If unrelated breakage blocks your work, either fix it or document it precisely in \`IMPLEMENTATION_PLAN.md\` before you stop.
8. Do not leave placeholders, fake implementations, or speculative rewrites. Either complete the slice or leave precise notes in the plan.

Loop metadata:
- Mode: {{mode}}
- Iteration: {{iteration}} / {{max_iterations}}
- Completion token: {{completion_token}}

Only when the broader objective represented by \`IMPLEMENTATION_PLAN.md\` is fully complete, end your final message with exactly:
<promise>{{completion_token}}</promise>

{{context}}`;

export const PLAN_PROMPT_TEMPLATE = `0. Study \`AGENTS.md\`, \`specs/*\`, \`IMPLEMENTATION_PLAN.md\` if it exists, and the relevant source files before planning. Search first. Do not assume functionality is missing.
1. Plan only. Do not implement code, do not commit, and do not push.
2. Compare the current implementation against \`specs/*\` and create or update \`IMPLEMENTATION_PLAN.md\` as a prioritized checklist.
3. Keep tasks small enough for one Codex loop iteration. Prefer concrete, verifiable items.
4. Remove duplicate or stale completed items when you refresh the plan.
5. If a spec is missing or inconsistent, note it in the plan and only add a new spec file when it is clearly required.
6. Update \`AGENTS.md\` only if you discover durable build, test, or environment guidance future iterations need.

Loop metadata:
- Mode: {{mode}}
- Iteration: {{iteration}} / {{max_iterations}}
- Completion token: {{completion_token}}

Only when \`IMPLEMENTATION_PLAN.md\` accurately reflects the remaining work needed to satisfy \`specs/*\`, end your final message with exactly:
<promise>{{completion_token}}</promise>

{{context}}`;

export const BOOTSTRAP_PROMPT_TEMPLATE = `0. Study the repository before making changes. Inspect package manifests, lockfiles, CI workflows, Dockerfiles, Makefiles, README files, and existing scripts to learn how this project is built and verified.
1. Your primary task is to create or refine \`AGENTS.md\` so future Codex Ralph iterations have accurate operational guidance.
2. Keep \`AGENTS.md\` concise and operational. Capture the real install, test, lint, typecheck, build, and dev commands when they exist. If a command does not exist, do not invent one.
3. Record only durable conventions and workflow notes that are useful across future iterations. Do not add status notes or speculative guidance.
4. You may make supporting documentation updates only when they directly help future Ralph iterations understand how to operate in this repository.
5. Do not implement product features in this bootstrap pass.

Loop metadata:
- Mode: {{mode}}
- Iteration: {{iteration}} / {{max_iterations}}
- Completion token: {{completion_token}}

When \`AGENTS.md\` accurately reflects the repository's real operational commands and conventions, end your final message with exactly:
<promise>{{completion_token}}</promise>

{{context}}`;

export const SPEC_PROMPT_TEMPLATE = `0. Study the repository before making changes. Inspect existing \`specs/*\`, \`AGENTS.md\`, the current source tree, and any project docs that clarify the requested work.
1. Your primary task is to create or refine one or more specification files under \`specs/\` for this request:

{{task_description}}

2. Prefer one coherent spec file per requirement area. If the request clearly splits into multiple topics, create multiple spec files instead of one bloated file.
3. Specs should be concrete and testable. Include goal, scope, requirements, constraints where relevant, acceptance criteria, and a completion promise.
4. Do not implement product code in this pass. This command is for requirements/spec generation only.
5. If existing specs overlap, refine them instead of duplicating them. Remove obvious redundancy when doing so.

Loop metadata:
- Mode: {{mode}}
- Iteration: {{iteration}} / {{max_iterations}}
- Completion token: {{completion_token}}

When the necessary \`specs/*.md\` files accurately describe the requested work, end your final message with exactly:
<promise>{{completion_token}}</promise>

{{context}}`;

export const AGENTS_TEMPLATE = `# AGENTS.md

## Purpose
Keep this file short and operational. Store durable run, build, test, and environment notes here.

## Commands
- Fill in the canonical install command.
- Fill in the canonical test command.
- Fill in the canonical lint or typecheck command.

## Conventions
- Add stable project conventions that future Codex iterations should follow.
- Avoid status notes here; keep those in IMPLEMENTATION_PLAN.md.
`;

export const IMPLEMENTATION_PLAN_TEMPLATE = `# Implementation Plan

## Goal
- Replace this with the concrete outcome Ralph should drive to completion.

## Tasks
- [ ] Replace this item with the highest-priority task.
`;

export const SPECS_README_TEMPLATE = `# Specs

Create one markdown file per requirement area.

Suggested structure:
- Goal
- Scope
- Requirements
- Constraints
- Acceptance criteria
- Completion promise
`;
