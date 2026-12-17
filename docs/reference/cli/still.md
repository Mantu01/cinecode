# `cinecode still`

Render a single frame to PNG, JPEG, WebP, AVIF, SVG, or PDF.

## Options

| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--file <path>` | Target | unset | Standalone composition file (file mode) |
| `-c, --composition <name>` | Target | unset | Composition name (requires `--file`) |
| `--timeline <id>` | Target | unset | Timeline ID from `main.ts` |
| `--scene <id>` | Target | unset | Scene ID from `main.ts` |
| `-f, --frame <number>` | Target | unset | Frame index to render |
| `--time <time>` | Target | unset | Timestamp (e.g. `00:00:01.000`, `1.5s`) |
| `-o, --out <path>` | Target | unset | Output file path |
| `--format <format>` | Format & Encoding | unset | Output format (`png`, `jpg`, `webp`, `avif`, `svg`, `pdf`) |
| `--resolution <WxH>` | Format & Encoding | unset | Resolution override (e.g. `1920x1080`) |
| `--width <number>` | Format & Encoding | unset | Output width in pixels |
| `--height <number>` | Format & Encoding | unset | Output height in pixels |
| `--transparent` | Format & Encoding | `false` | Preserve transparent alpha background |
| `-q, --quality <n>` | Format & Encoding | unset | Compression quality (`1`–`100`) |
| `--overwrite` | Execution & Cache | `false` | Overwrite existing output file |
| `--seed <number>` | Execution & Cache | unset | Deterministic seed |
| `--dry-run` | Execution & Cache | `false` | Print render plan without writing files |
| `--explain` | Execution & Cache | `false` | Print resolved parameters and origins |
| `--profile` | Execution & Cache | `false` | Report per-target timing breakdown |

## Example

```bash
cinecode still --file ./main.ts --frame 0 --out ./output/frame-0.png
```
