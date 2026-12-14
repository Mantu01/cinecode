import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const isFullMode = process.argv.includes("--full");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cinecodePkgDir = path.join(repoRoot, "packages", "cinecode");
const createPkgDir = path.join(repoRoot, "packages", "create-cinecode");

function runNpmPack(pkgDir, destDir, cacheDir) {
  const npmCli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const out = existsSync(npmCli)
    ? execFileSync(process.execPath, [npmCli, "pack", "--pack-destination", destDir, "--cache", cacheDir], {
        cwd: pkgDir,
        encoding: "utf8",
      })
    : execFileSync("npm", ["pack", "--pack-destination", destDir, "--cache", cacheDir], {
        cwd: pkgDir,
        encoding: "utf8",
      });
  const tgzName = out.trim().split(/\r?\n/).pop().trim();
  const full = path.join(destDir, tgzName);
  if (!existsSync(full)) throw new Error(`npm pack output missing: ${full}`);
  return full;
}

function copyDepsRecursive(pkgJson, searchRoots, targetNodeModules, visited = new Set()) {
  mkdirSync(targetNodeModules, { recursive: true });
  const depNames = [
    ...Object.keys(pkgJson.dependencies ?? {}),
    ...Object.keys(pkgJson.optionalDependencies ?? {}),
  ];
  for (const dep of depNames) {
    if (visited.has(dep)) continue;
    visited.add(dep);
    const dest = path.join(targetNodeModules, dep);
    let source = null;
    for (const root of searchRoots) {
      const candidate = path.join(root, dep);
      if (existsSync(candidate)) {
        source = realpathSync(candidate);
        break;
      }
    }
    if (!source) continue;
    if (!existsSync(dest)) {
      mkdirSync(path.dirname(dest), { recursive: true });
      cpSync(source, dest, { recursive: true, dereference: true });
    }
    const subPkgPath = path.join(source, "package.json");
    if (existsSync(subPkgPath)) {
      const subPkg = JSON.parse(readFileSync(subPkgPath, "utf8"));
      const pnpmContainer = dep.startsWith("@") ? path.resolve(source, "../..") : path.resolve(source, "..");
      copyDepsRecursive(subPkg, [pnpmContainer, ...searchRoots], targetNodeModules, visited);
    }
  }
}

// Note: GNU tar reads "C:\" as a remote host and rejects backslashes; try native, MSYS and plain forms
function msysPath(value) {
  return process.platform === "win32" && /^[A-Za-z]:[\\/]/.test(value)
    ? `/${value[0].toLowerCase()}${value.slice(2).replaceAll("\\", "/")}`
    : value;
}

function runTar(args, options = {}) {
  const attempts = [
    ["--force-local", ...args],
    args.map((arg) => msysPath(arg)),
    args,
  ];
  let lastError;
  for (const attempt of attempts) {
    try {
      return execFileSync("tar", attempt, { stdio: ["ignore", "pipe", "pipe"], ...options });
    } catch (error) {
      if (!error || typeof error.status !== "number") throw error;
      lastError = error;
    }
  }
  throw lastError;
}

const tempRoot = mkdtempSync(path.join(tmpdir(), "cinecode-install-gate-"));
try {
  const packDir = path.join(tempRoot, "tarballs");
  const cacheDir = path.join(tempRoot, "npm-cache");
  mkdirSync(packDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  const cinecodeTgz = runNpmPack(cinecodePkgDir, packDir, cacheDir);
  const createTgz = runNpmPack(createPkgDir, packDir, cacheDir);

  const tarContents = runTar(["-tf", cinecodeTgz], { encoding: "utf8" });
  for (const required of [
    "package/dist/docs/index.md",
    "package/dist/docs/llms.txt",
    "package/dist/docs/messages/cc4012.md",
    "package/dist/docs/reference/cli/still.md",
    "package/cinecode.schema.json",
    "package/cinecode.air.schema.json",
  ]) {
    if (!tarContents.includes(required)) {
      throw new Error(`Packed cinecode tarball missing required file: ${required}`);
    }
  }

  // Clean-room project completely outside the monorepo
  const consumerDir = path.join(tempRoot, "consumer");
  const installedCinecode = path.join(consumerDir, "node_modules", "cinecode");
  mkdirSync(installedCinecode, { recursive: true });
  runTar(["-xzf", cinecodeTgz, "-C", installedCinecode, "--strip-components=1"]);

  const installedPkg = JSON.parse(readFileSync(path.join(installedCinecode, "package.json"), "utf8"));
  copyDepsRecursive(
    installedPkg,
    [path.join(cinecodePkgDir, "node_modules"), path.join(repoRoot, "node_modules")],
    path.join(consumerDir, "node_modules"),
  );

  writeFileSync(
    path.join(consumerDir, "package.json"),
    JSON.stringify({ name: "clean-room-consumer", version: "1.0.0", type: "module" }, null, 2),
    "utf8",
  );

  // Verify 3-hop require.resolve('cinecode/package.json') from clean-room consumer
  const resolvedPkgRoot = execFileSync(
    process.execPath,
    ["-p", "require('path').dirname(require.resolve('cinecode/package.json'))"],
    { cwd: consumerDir, encoding: "utf8" },
  ).trim();
  if (path.resolve(resolvedPkgRoot) !== path.resolve(installedCinecode)) {
    throw new Error(`require.resolve('cinecode/package.json') resolved to ${resolvedPkgRoot}, expected ${installedCinecode}`);
  }
  const resolvedDocsDir = path.join(resolvedPkgRoot, "dist", "docs");
  if (!existsSync(path.join(resolvedDocsDir, "llms.txt")) || !existsSync(path.join(resolvedDocsDir, "index.md"))) {
    throw new Error(`Installed dist/docs missing llms.txt or index.md in ${resolvedDocsDir}`);
  }

  const cliBin = path.join(installedCinecode, "dist", "esm", "cli", "main.js");

  // Verify offline `cinecode explain` and `cinecode schema` inside clean-room consumer
  const explainJson = execFileSync(process.execPath, [cliBin, "explain", "CC4012", "--json"], {
    cwd: consumerDir,
    encoding: "utf8",
  });
  const explainEnv = JSON.parse(explainJson);
  if (!explainEnv.ok || explainEnv.result.docs !== "messages/cc4012.md" || !existsSync(explainEnv.result.docsPath)) {
    throw new Error(`Clean-room explain CC4012 failed: ${explainJson}`);
  }
  if (!path.resolve(explainEnv.result.docsPath).startsWith(path.resolve(installedCinecode))) {
    throw new Error(`explain docsPath leaked outside clean-room install: ${explainEnv.result.docsPath}`);
  }

  const explainTopicJson = execFileSync(process.execPath, [cliBin, "explain", "still", "--json"], {
    cwd: consumerDir,
    encoding: "utf8",
  });
  const topicEnv = JSON.parse(explainTopicJson);
  if (!topicEnv.ok || !String(topicEnv.result.content).includes("still")) {
    throw new Error(`Clean-room explain still failed: ${explainTopicJson}`);
  }

  const schemaJson = execFileSync(process.execPath, [cliBin, "schema", "air", "--json"], {
    cwd: consumerDir,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const schemaEnv = JSON.parse(schemaJson);
  if (!schemaEnv.ok || schemaEnv.result.kind !== "air") {
    throw new Error(`Clean-room schema air failed: ${schemaJson}`);
  }

  // Verify packed create-cinecode scaffolds AGENTS.md bootloader <= 120 tokens
  const creatorDir = path.join(tempRoot, "creator");
  const installedCreate = path.join(creatorDir, "node_modules", "create-cinecode");
  mkdirSync(installedCreate, { recursive: true });
  runTar(["-xzf", createTgz, "-C", installedCreate, "--strip-components=1"]);
  const createPkg = JSON.parse(readFileSync(path.join(installedCreate, "package.json"), "utf8"));
  copyDepsRecursive(
    createPkg,
    [path.join(createPkgDir, "node_modules"), path.join(repoRoot, "node_modules")],
    path.join(creatorDir, "node_modules"),
  );

  const scaffoldDir = path.join(tempRoot, "scaffolded-project");
  execFileSync(
    process.execPath,
    [path.join(installedCreate, "dist", "esm", "cli.js"), scaffoldDir, "--ts", "--skip-install", "--no-git"],
    { cwd: tempRoot, encoding: "utf8" },
  );
  const agentsMd = readFileSync(path.join(scaffoldDir, "AGENTS.md"), "utf8");
  const agentsTokens = Math.ceil(Buffer.byteLength(agentsMd, "utf8") / 4);
  if (!agentsMd.includes("<!-- BEGIN:cinecode-agent-rules -->") || agentsTokens > 120) {
    throw new Error(`Scaffolded AGENTS.md invalid or exceeds 120 tokens (${agentsTokens})`);
  }

  const scaffoldNodeModules = path.join(scaffoldDir, "node_modules");
  cpSync(path.join(consumerDir, "node_modules"), scaffoldNodeModules, { recursive: true, dereference: true });
  const scaffoldCli = path.join(scaffoldNodeModules, "cinecode", "dist", "esm", "cli", "main.js");

  const envFfmpeg = process.env.CINECODE_TEST_FFMPEG || process.env.CINECODE_FFMPEG_PATH;
  const envFfprobe = process.env.CINECODE_TEST_FFPROBE || process.env.CINECODE_FFPROBE_PATH;
  const probeMod = await import(pathToFileURL(path.join(installedCinecode, "dist", "esm", "binary", "probe.js")).href);
  const resolvedFfmpeg = envFfmpeg || probeMod.systemPath("ffmpeg");
  const resolvedFfprobe = envFfprobe || probeMod.systemPath("ffprobe");
  const hasRealBinaries = Boolean(
    resolvedFfmpeg && resolvedFfprobe && existsSync(resolvedFfmpeg) && existsSync(resolvedFfprobe),
  );

  if (hasRealBinaries) {
    const installerMod = await import(pathToFileURL(path.join(installedCinecode, "dist", "esm", "binary", "installer.js")).href);
    await installerMod.installProjectBinaries({
      projectRoot: scaffoldDir,
      sources: { ffmpeg: resolvedFfmpeg, ffprobe: resolvedFfprobe },
    });
  }

  const validateEnv = JSON.parse(
    execFileSync(process.execPath, [scaffoldCli, "validate", "--json"], { cwd: scaffoldDir, encoding: "utf8" }),
  );
  if (!validateEnv.ok) throw new Error("Clean-room scaffold validate failed");

  const doctorProc = spawnSync(process.execPath, [scaffoldCli, "doctor", "--json"], {
    cwd: scaffoldDir,
    encoding: "utf8",
  });
  const doctorRaw = String(doctorProc.stdout ?? "").trim();
  const doctorEnv = JSON.parse(doctorRaw);
  const checks = doctorEnv.result?.checks ?? [];
  const coreNonBinaryFailed = hasRealBinaries
    ? checks.filter((c) => c.status === "FAIL")
    : checks.filter(
        (c) =>
          c.status === "FAIL" &&
          !["Binaries", "Encoders", "Hardware", "Hardware Acceleration", "Hardware Encoders"].includes(c.name),
      );
  if (coreNonBinaryFailed.length > 0) {
    throw new Error(`Clean-room doctor core checks failed: ${coreNonBinaryFailed.map((c) => c.name).join(", ")}`);
  }
  if (hasRealBinaries && (!doctorEnv.ok || doctorProc.status !== 0)) {
    throw new Error(`Clean-room scaffold doctor failed with binaries installed: ${doctorRaw}`);
  }

  if (isFullMode) {
    if (!hasRealBinaries) {
      throw new Error(
        "install-gate --full requires ffmpeg & ffprobe: set CINECODE_TEST_FFMPEG and CINECODE_TEST_FFPROBE or install binaries on PATH.",
      );
    }

    const stillPath = path.join(scaffoldDir, "output", "still-0.png");
    const stillEnv = JSON.parse(execFileSync(process.execPath, [scaffoldCli, "still", "--frame", "0", "--out", stillPath, "--json"], { cwd: scaffoldDir, encoding: "utf8" }));
    if (!stillEnv.ok || !existsSync(stillPath) || statSync(stillPath).size === 0) throw new Error("Clean-room scaffold still failed");

    const mp4Path = path.join(scaffoldDir, "output", "smoke.mp4");
    const renderEnv = JSON.parse(execFileSync(process.execPath, [scaffoldCli, "render", "--frames", "0-4", "--quality", "draft", "--out", mp4Path, "--json"], { cwd: scaffoldDir, encoding: "utf8" }));
    if (!renderEnv.ok || !existsSync(mp4Path) || statSync(mp4Path).size === 0) throw new Error("Clean-room scaffold render failed");

    const exportPath = path.join(scaffoldDir, "output", "scene.json");
    const exportEnv = JSON.parse(execFileSync(process.execPath, [scaffoldCli, "export", "--target", "json", "--out", exportPath, "--json"], { cwd: scaffoldDir, encoding: "utf8" }));
    if (!exportEnv.ok || !existsSync(exportPath) || statSync(exportPath).size === 0) throw new Error("Clean-room scaffold export failed");

    const devChild = spawn(process.execPath, [scaffoldCli, "dev", "--port", "4189", "--host", "127.0.0.1"], { cwd: scaffoldDir, stdio: "ignore" });
    try {
      let devOk = false;
      for (let i = 0; i < 40; i += 1) {
        if (devChild.exitCode !== null) throw new Error(`Clean-room dev exited with code ${devChild.exitCode}`);
        try {
          const res = await fetch("http://127.0.0.1:4189/api/studio/capabilities");
          if (res.ok) {
            await res.json();
            devOk = true;
            break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 250));
      }
      if (!devOk) throw new Error("Clean-room dev server smoke check timed out");
    } finally {
      devChild.kill("SIGTERM");
    }
  }

  console.log(
    `install-gate ok: packed cinecode & create-cinecode verified in clean room (AGENTS.md ${agentsTokens} tokens, dist/docs embedded & offline explain/schema${isFullMode ? " + full pipeline" : ""} passed)`,
  );
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
