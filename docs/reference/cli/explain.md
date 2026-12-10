---
id: reference-cli-explain
title: cinecode explain
description: Explain a Cinecode CCxxxx error code or documentation topic
kind: reference
contract:
  type: cli
  target: explain
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode explain`

Explain a Cinecode CCxxxx error code or documentation topic

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode explain [code-or-topic]`
- **Category / Kind:** maintenance / read (outcome: report)
- **Aliases:** none
- **Reads:** dist/docs/, error catalog
- **Writes:** stdout
- **Machine Result Keys:** `mode`, `code`, `message`, `fixHint`, `category`, `exitCode`, `docs`, `docsPath`, `docsRoot`, `topic`, `title`, `content`, `errors`, `topics`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--list` | Target | `false` | List all documented topics and CCxxxx error codes |
<!-- GENERATED:END -->

## Example

```bash
cinecode explain CC4012
```
