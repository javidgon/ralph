# Ralph

`ralph` is a small CLI for running a repeatable AI implementation loop in any local repository with Codex or Claude Code.

It is intentionally narrow: one agent, one loop, durable local state. Ralph is designed to help you iterate reliably across non-interactive runs without turning your project into a heavy orchestration system.

Ralph is inspired by the "outer loop" pattern for AI-assisted software delivery: bootstrap operational context, generate specs, plan implementation, then execute in small verified slices. Instead of keeping this process in chat history, Ralph stores the workflow artifacts directly in your repository so each run starts with durable, inspectable context.

In practice, this helps teams avoid two common failure modes with coding agents:

- losing context between runs
- drifting from agreed specs and plans during implementation

Ralph is not trying to be a general multi-agent platform. It is a focused, scriptable loop runner that works with existing repos and existing CLI agents.

## Why Ralph

- Repeatable loop for `bootstrap`, `spec`, `plan`, and `build`
- Project-local state in `.ralph/` so each run can continue from prior context
- Minimal command surface that maps directly to a practical workflow
- Agent-agnostic support for both Codex and Claude Code

## Requirements

- Node.js `>=20`
- A supported agent CLI available in `PATH`
- Codex: `codex` (or `codex.cmd` on Windows)
- Claude Code: `claude` (or `claude.cmd` on Windows)

If your agent executable is not on `PATH`, use `--agent-binary <path-or-command>`.

## Install

From this repository:

```bash
npm install
npm link
```

Then verify:

```bash
ralph --help
```

## Quick Start

```bash
ralph init
ralph config set agent codex
ralph config set model gpt-5-codex
ralph config set build.maxIterations 20
ralph bootstrap
ralph spec "Add CSV export for dashboard reports"
ralph doctor
ralph plan --max-iterations 1
ralph build
```

Use Claude instead:

```bash
ralph config set agent claude
ralph config set model sonnet
```

## Workflow

1. `ralph init` creates Ralph scaffolding in your repository.
2. `ralph bootstrap` creates or refines `AGENTS.md`.
3. `ralph spec "<request>"` writes or updates files under `specs/`.
4. `ralph doctor` checks setup before spending more tokens.
5. `ralph plan` updates `IMPLEMENTATION_PLAN.md`.
6. `ralph build` executes implementation iterations.
7. `ralph status` and `ralph add-context` let you monitor and steer.

## Commands

- `ralph init [--force]`
- `ralph config <list|get|set|unset|path> ...`
- `ralph bootstrap [options] [-- <extra agent args>]`
- `ralph spec [options] <description> [-- <extra agent args>]`
- `ralph plan [options] [-- <extra agent args>]`
- `ralph build [options] [-- <extra agent args>]`
- `ralph doctor [--agent <name>] [--agent-binary <path>]`
- `ralph status`
- `ralph add-context <text>`
- `ralph clear-context`

Run `ralph --help` for full CLI help text.

## Loop Options

The loop commands (`bootstrap`, `spec`, `plan`, `build`) support:

- `--agent <codex|claude>`
- `--max-iterations <n>` where `0` means unlimited
- `--model <name>`
- `--prompt-file <path>`
- `--completion-token <token>`
- `--sandbox <mode>` (Codex-oriented)
- `--no-full-auto`
- `--dangerous`
- `--search` (Codex-oriented)
- `--skip-git-repo-check` (Codex-oriented)
- `--agent-binary <path-or-command>`

Pass extra agent flags after `--`:

```bash
ralph build -- --verbose
ralph build --agent codex -- --config model_reasoning_effort="high"
```

## Configuration

Ralph stores project-local config in `.ralph/config.json`.

Precedence:

1. Explicit CLI flags
2. Mode-specific config such as `build.model`
3. Root config such as `model`
4. Built-in defaults

Examples:

```bash
ralph config set agent codex
ralph config set model gpt-5-codex
ralph config set build.maxIterations 30
ralph config set build.search true
ralph config set doctor.agent claude
```

Common keys:

- Root: `agent`, `model`, `maxIterations`, `promptFile`, `completionToken`, `sandbox`, `fullAuto`, `dangerouslyBypassApprovalsAndSandbox`, `search`, `skipGitRepoCheck`, `agentBinary`
- Mode overrides: `bootstrap.<key>`, `spec.<key>`, `plan.<key>`, `build.<key>`, `doctor.agent`, `doctor.agentBinary`

## Files Ralph Creates

`ralph init` creates these files if missing:

- `PROMPT_bootstrap.md`
- `PROMPT_spec.md`
- `PROMPT_plan.md`
- `PROMPT_build.md`
- `AGENTS.md`
- `IMPLEMENTATION_PLAN.md`
- `specs/README.md`

Runtime state is kept in `.ralph/`:

- `config.json`
- `state.json`
- `history.json`
- `context.md`
- `last-message.txt`

## Safety

Defaults are powerful and optimized for unattended operation:

- Codex runs with `--full-auto` by default
- Codex sandbox defaults to `workspace-write`
- Claude maps full-auto behavior to its non-interactive permission-skipping mode

Use `--dangerous` only inside an external sandbox you trust (for example, a disposable VM or container).

## Platform and Compatibility

- CI runs tests on Windows, Linux, and macOS.
- Agent CLI availability is still your responsibility in each environment.
- If command resolution is unusual on your machine, set `--agent-binary`.

## Testing

```bash
npm test
npm run test:coverage
```

Coverage thresholds:

- line coverage >= 90%
- function coverage >= 90%

## Contributing

1. Fork or branch from `main`.
2. Install dependencies with `npm install`.
3. Run `npm test` before opening a PR.
4. Include docs updates when behavior changes.

## Limitations

- Ralph intentionally focuses on the Ralph loop and does not provide broad multi-agent orchestration features.
- Output quality depends heavily on the quality of `AGENTS.md`, your specs, and `IMPLEMENTATION_PLAN.md`.
- Some options are agent-specific and ignored by the other agent.

## License

MIT (see `package.json`).
