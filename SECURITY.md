# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.x     | :white_check_mark: |
| < 1.0   | :x:                |

## Reporting a Vulnerability

We take the security of Cinecode seriously. If you discover a security vulnerability, please do **not** create a public GitHub issue.

Please report security vulnerabilities privately via one of:
- **Email:** `security@cinecode.dev`
- **GitHub Private Vulnerability Reporting:** [Security Advisories](https://github.com/Mantu01/cinecode/security/advisories/new)

### Response Targets

- **Initial acknowledgement:** within 24 hours.
- **Triage & assessment:** within 72 hours.
- **Coordinated patch & advisory:** within 14 days of a confirmed exploit.

## Scope & Trust Model

- **User project code & plugins:** `cinecode.config.ts`, `main.ts`, scenes, and plugins run with full user privileges and are **not** sandboxed.
- **Untrusted media & dev server:** Media inputs, FFmpeg invocations, SVG parsing, and the dev/preview server are hardened against path traversal, SSRF, decompression bombs, and unauthorized writes. See [`docs/security/threat-model.md`](docs/security/threat-model.md).
- **Privacy:** No telemetry; no data leaves your machine except explicit `upgrade --confirm` and `media download --confirm` / `--allow-network` actions.
