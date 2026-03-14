import { resolve } from "node:path";
import process from "node:process";

export const AGENT_IDS = ["codex", "claude"];

export const AGENTS = {
  codex: {
    id: "codex",
    displayName: "Codex",
    defaultBinary: process.platform === "win32" ? "codex.cmd" : "codex",
    buildInvocation(options, _prompt, lastMessageFile) {
      const args = ["exec", "-", "--output-last-message", lastMessageFile];

      if (options.model) {
        args.push("--model", options.model);
      }

      if (options.dangerouslyBypassApprovalsAndSandbox) {
        args.push("--dangerously-bypass-approvals-and-sandbox");
      } else if (options.fullAuto) {
        args.push("--full-auto");
        if (options.sandbox) {
          args.push("--sandbox", options.sandbox);
        }
      } else if (options.sandbox) {
        args.push("--sandbox", options.sandbox);
      }

      if (options.search) {
        args.push("--search");
      }

      if (options.skipGitRepoCheck) {
        args.push("--skip-git-repo-check");
      }

      for (const extraArg of options.agentArgs) {
        args.push(extraArg);
      }

      return {
        args,
        stdinText: _prompt,
      };
    },
    getCompletionText({ stdoutText, lastMessageText }) {
      return lastMessageText || stdoutText;
    },
    getUnsupportedOptionWarnings(options) {
      const warnings = [];
      if (options.agentArgs.length > 0) {
        return warnings;
      }
      return warnings;
    },
  },
  claude: {
    id: "claude",
    displayName: "Claude Code",
    defaultBinary: process.platform === "win32" ? "claude.cmd" : "claude",
    buildInvocation(options, prompt) {
      const args = ["-p", prompt];

      if (options.model) {
        args.push("--model", options.model);
      }

      if (options.dangerouslyBypassApprovalsAndSandbox || options.fullAuto) {
        args.push("--dangerously-skip-permissions");
      }

      for (const extraArg of options.agentArgs) {
        args.push(extraArg);
      }

      return {
        args,
        stdinText: null,
      };
    },
    getCompletionText({ stdoutText }) {
      return stdoutText;
    },
    getUnsupportedOptionWarnings(options) {
      const warnings = [];
      if (options.search) {
        warnings.push("`--search` is ignored for Claude.");
      }
      if (options.skipGitRepoCheck) {
        warnings.push("`--skip-git-repo-check` is ignored for Claude.");
      }
      if (options.sandbox && options.sandbox !== "workspace-write") {
        warnings.push("`--sandbox` is Codex-specific and is ignored for Claude.");
      }
      if (!options.fullAuto && !options.dangerouslyBypassApprovalsAndSandbox) {
        warnings.push("Claude may still prompt for permissions unless you use `--no-full-auto` intentionally in an attended run.");
      }
      return warnings;
    },
  },
};

export function getAgent(agentId) {
  const agent = AGENTS[agentId];
  if (!agent) {
    throw new Error(`Unsupported agent: ${agentId}`);
  }
  return agent;
}

export function resolveAgentBinary(agentId, binaryOverride, cwd = process.cwd()) {
  if (binaryOverride) {
    if (/[\\/]/.test(binaryOverride) || /^[A-Za-z]:/.test(binaryOverride)) {
      return resolve(cwd, binaryOverride);
    }
    return binaryOverride;
  }

  return getAgent(agentId).defaultBinary;
}
