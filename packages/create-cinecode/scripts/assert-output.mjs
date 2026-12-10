import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function isInside(parentDir, childPath) {
  const rel = path.relative(parentDir, childPath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function validateExportTarget(packageDir, emitDir, subpath, condition, target, errors) {
  const resolved = path.resolve(packageDir, target);
  if (!existsSync(resolved) || !statSync(resolved).isFile()) {
    errors.push(`missing export target for "${subpath}" (${condition}): ${target}`);
    return;
  }
  if (condition === "import" && target.startsWith("./dist/esm/")) {
    if (!target.endsWith(".js") || !isInside(emitDir, resolved)) {
      errors.push(`export "${subpath}" import must map inside dist/esm/*.js: ${target}`);
    }
  }
  if (condition === "types" && target.startsWith("./dist/esm/")) {
    if (!target.endsWith(".d.ts") || !isInside(emitDir, resolved)) {
      errors.push(`export "${subpath}" types must map inside dist/esm/*.d.ts: ${target}`);
    }
  }
}

function collectExportTargets(packageDir, emitDir, subpath, value, errors) {
  if (typeof value === "string") {
    validateExportTarget(packageDir, emitDir, subpath, "default", value, errors);
    return;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    errors.push(`invalid export entry for "${subpath}"`);
    return;
  }
  if (typeof value.import === "string" && value.import.startsWith("./dist/esm/") && typeof value.types !== "string") {
    errors.push(`export "${subpath}" is missing a matching "types" declaration`);
  }
  for (const [condition, target] of Object.entries(value)) {
    if (typeof target === "string") {
      validateExportTarget(packageDir, emitDir, subpath, condition, target, errors);
    } else {
      collectExportTargets(packageDir, emitDir, `${subpath}.${condition}`, target, errors);
    }
  }
}

export function assertBuildOutput({ packageDir, emitDir, binEntries = [] }) {
  const errors = [];
  if (!existsSync(emitDir) || !statSync(emitDir).isDirectory()) {
    throw new Error(`build output verification failed: missing emitDir ${emitDir}`);
  }

  const manifest = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8"));
  if (typeof manifest.types === "string") {
    const typesPath = path.resolve(packageDir, manifest.types);
    if (!existsSync(typesPath) || !statSync(typesPath).isFile()) {
      errors.push(`missing package "types" target: ${manifest.types}`);
    }
  }

  if (manifest.exports && typeof manifest.exports === "object") {
    for (const [subpath, target] of Object.entries(manifest.exports)) {
      collectExportTargets(packageDir, emitDir, subpath, target, errors);
    }
  }

  if (Array.isArray(manifest.files)) {
    for (const entry of manifest.files) {
      if (typeof entry !== "string" || entry.includes("*")) continue;
      if (!existsSync(path.resolve(packageDir, entry))) {
        errors.push(`missing package "files" entry: ${entry}`);
      }
    }
  }

  const uniqueBins = [
    ...new Set([
      ...binEntries.map((entry) => path.resolve(packageDir, entry)),
      ...Object.values(manifest.bin ?? {}).map((entry) => path.resolve(packageDir, entry)),
    ]),
  ];
  for (const binPath of uniqueBins) {
    if (!existsSync(binPath) || !statSync(binPath).isFile()) {
      errors.push(`missing bin target: ${binPath}`);
      continue;
    }
    const firstLine = readFileSync(binPath, "utf8").split(/\r?\n/, 1)[0] ?? "";
    if (!firstLine.startsWith("#!/usr/bin/env node")) {
      errors.push(`bin target missing node shebang: ${binPath}`);
    }
  }

  const emitFiles = walkFiles(emitDir);
  const scripts = emitFiles.filter((file) => /\.(js|mjs|cjs)$/.test(file)).length;
  const declarations = emitFiles.filter((file) => /\.d\.(ts|mts|cts)$/.test(file)).length;
  if (scripts === 0) errors.push(`no JavaScript files emitted under ${emitDir}`);
  if (declarations === 0) errors.push(`no declaration files emitted under ${emitDir}`);

  if (errors.length > 0) {
    throw new Error(`build output verification failed:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  }

  const distRoot = path.dirname(emitDir);
  const files = existsSync(distRoot) ? walkFiles(distRoot).length : emitFiles.length;
  return { scripts, declarations, bins: uniqueBins.length, files };
}
