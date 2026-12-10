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

--ts                 Use TypeScript
--js                 Use JavaScript
--fps <number>       Frames per second (default 30)
--resolution <size>  Preset or WxH (default 1920x1080)
--no-git             Skip git initialization
--skip-install       Skip dependency installation
-f, --force          Proceed if the directory is not empty
--dry-run            Print the plan without writing files
-v, --verbose        Verbose output
```

The generated project pins the framework on a registry range and ships a starter `main.ts` (or `main.js`) entry, `media/`, `output/`, and `tsconfig.json` / `jsconfig.json`. Requires Node.js 22.18.0 or newer.

## Documentation

- [Documentation Portal](https://github.com/Mantu01/cinecode/tree/main/docs)
- Run `npx cinecode explain --list` inside a scaffolded project for offline package documentation.

## License

MIT
