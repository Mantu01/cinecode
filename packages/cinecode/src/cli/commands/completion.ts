import { createError, ErrorCode } from "../../errors/index.js";
import { COMMANDS } from "../registry/assemble.js";
import { runReport } from "../output/run-report.js";
import { processStdout } from "../output/streams.js";

export type CompletionShell = "bash" | "zsh" | "fish" | "powershell";

function commandFlags(flags: string): string[] {
  return flags.split(/[,\s]+/).filter((t) => t.startsWith("-"));
}

export function generateCompletionScript(shell: CompletionShell): string {
  const visible = COMMANDS.filter((c) => !c.hidden);
  const names = visible.map((c) => c.name);
  const globalFlags = ["--root", "--config", "--json", "--no-color", "--verbose", "--quiet", "--log-level", "--events", "--help", "--version"];

  if (shell === "bash") {
    const cases = visible
      .map((c) => {
        const opts = [...globalFlags, ...c.options.flatMap((o) => commandFlags(o.flags))].join(" ");
        return `      ${c.name}) COMPREPLY=($(compgen -W "${opts}" -- "$cur")); return 0 ;;`;
      })
      .join("\n");
    return [
      "_cinecode_completions() {",
      '  local cur="${COMP_WORDS[COMP_CWORD]}"',
      '  local cmd="${COMP_WORDS[1]}"',
      '  if [[ $COMP_CWORD -eq 1 ]]; then',
      `    COMPREPLY=($(compgen -W "${names.join(" ")} ${globalFlags.join(" ")}" -- "$cur"))`,
      "    return 0",
      "  fi",
      '  case "$cmd" in',
      cases,
      "  esac",
      "}",
      "complete -F _cinecode_completions cinecode",
      "",
    ].join("\n");
  }

  if (shell === "zsh") {
    const cmds = visible.map((c) => `'${c.name}:${c.summary.replace(/'/g, "")}'`).join(" ");
    return [
      "#compdef cinecode",
      "_cinecode() {",
      `  local -a commands; commands=(${cmds})`,
      "  _arguments '1:command:->cmd' '*::arg:->args'",
      "  case $state in",
      "    cmd) _describe 'command' commands ;;",
      "  esac",
      "}",
      "_cinecode",
      "",
    ].join("\n");
  }

  if (shell === "fish") {
    const lines = visible.map((c) => `complete -c cinecode -f -n "__fish_use_subcommand" -a "${c.name}" -d "${c.summary.replace(/"/g, "'")}"`);
    for (const c of visible) {
      for (const opt of c.options) {
        const long = opt.flags.split(/[,\s]+/).find((t) => t.startsWith("--"))?.slice(2);
        if (long) lines.push(`complete -c cinecode -n "__fish_seen_subcommand_from ${c.name}" -l "${long}" -d "${opt.description.replace(/"/g, "'")}"`);
      }
    }
    return lines.join("\n") + "\n";
  }

  const psCommands = names.map((n) => `'${n}'`).join(", ");
  return [
    "Register-ArgumentCompleter -Native -CommandName cinecode -ScriptBlock {",
    "  param($wordToComplete, $commandAst, $cursorPosition)",
    `  @(${psCommands}) | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_) }`,
    "}",
    "",
  ].join("\n");
}

export async function completionCommand(shellInput?: string): Promise<void> {
  const shell = (shellInput ?? "").trim().toLowerCase();
  if (shell !== "bash" && shell !== "zsh" && shell !== "fish" && shell !== "powershell") {
    throw createError(ErrorCode.CC1014, {
      option: "shell",
      value: shellInput ?? "",
      expected: "bash, zsh, fish, or powershell",
    });
  }
  const script = generateCompletionScript(shell);
  runReport.result({ shell, script });
  if (!runReport.isMachine()) {
    processStdout(script);
  }
}
