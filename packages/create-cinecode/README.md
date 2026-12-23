# create-cinecode

Scaffold a Cinecode project.

```bash
pnpm create cinecode my-film
# or
npx create-cinecode@latest my-film
```

## Usage

```
create-cinecode <directory> [options]

--ts                    Use TypeScript (skips the language prompt)
--js                    Use JavaScript (skips the language prompt)
-n, --name <name>       Project package name (slugified)
-t, --template <name>   Template preset (typescript, javascript, starter, video, graphic, audio, pdf, 3d, anime)
--fps <number>          Frames per second (default 30)
--resolution <WxH>      Resolution geometry, e.g. 1920x1080 (default 1920x1080)
--pm <pm>               Package manager: pnpm, npm, yarn, bun
--install-binaries      Install verified FFmpeg binaries into .cinecode/bin after scaffold
--no-git                Skip git initialization
--local-link            Use local workspace dependency for development
--skip-install          Skip dependency installation
-f, --force             Proceed if the directory is not empty
--dry-run               Print the plan without writing files
-v, --verbose           Verbose output
```

The generated project pins the framework on a registry range and ships a starter `main.ts` (or `main.js`) entry, `src/`, `media/`, `output/`, `.cinecode/cache/`, `AGENTS.md`, and `tsconfig.json` / `jsconfig.json`. Requires Node.js 22.18.0 or newer.

## Documentation

- [Documentation Portal](https://github.com/Mantu01/cinecode/tree/main/docs)
- Run `npx cinecode explain --list` inside a scaffolded project for offline package documentation.

## License

MIT
