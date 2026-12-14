---
id: reference-api-agent
title: cinecode/agent
description: API exports for cinecode/agent.
kind: reference
contract:
  type: api
  target: ./agent
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/agent`

Import from `cinecode/agent` (13 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AGENT_BOOTLOADER_BEGIN` | const | `"<!-- BEGIN:cinecode-agent-rules -->"` |
| `AGENT_BOOTLOADER_BLOCK` | const | `string` |
| `AGENT_BOOTLOADER_END` | const | `"<!-- END:cinecode-agent-rules -->"` |
| `AGENT_BOOTLOADER_MAX_TOKENS` | const | `120` |
| `AgentBootloaderOptions` | interface | `AgentBootloaderOptions` |
| `AgentBootloaderResult` | interface | `AgentBootloaderResult` |
| `estimateTokens` | function | `(text: string): number` |
| `extractManagedBlock` | function | `(content: string): string` |
| `isAgentRulesOptedOut` | function | `(projectRoot: string, options?: AgentBootloaderOptions): ...` |
| `mergeManagedBlock` | function | `(existingContent: string \| null, managedBlock: string): s...` |
| `renderBootloaderDocument` | function | `(existingContent: string \| null): string` |
| `stripLegacyAgentTemplate` | function | `(content: string): string` |
| `upsertAgentBootloader` | function | `(projectRoot: string, options?: AgentBootloaderOptions): ...` |
<!-- GENERATED:END -->
