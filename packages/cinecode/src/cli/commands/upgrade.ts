import { get } from "node:https";
import { dirname } from "node:path";
import { upsertAgentBootloader } from "../../agent/bootloader.js";
import { findConfigUpward, resolveProjectLocation } from "../../config/project.js";
import { ConfigMigrationEngine, type ConfigDiffEntry } from "../../config/migration/engine.js";
import { SCHEMA_VERSION } from "../../config/zod-schema.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { CINECODE_VERSION } from "../../version.js";
import { runReport } from "../output/run-report.js";

export interface UpgradeInfo {
  readonly currentVersion: string;
  readonly latestVersion: string;
  readonly hasUpgrade: boolean;
  readonly reachable: boolean;
  readonly changelogUrl?: string;
  readonly breakingChanges?: string[];
}

export interface UpgradeCommandOptions {
  readonly confirm?: boolean;
  readonly write?: boolean;
  readonly dryRun?: boolean;
  readonly from?: string;
  readonly to?: string;
  readonly config?: string;
  readonly root?: string;
}

function fetchLatestVersion(): Promise<string | null> {
  return new Promise((resolvePromise) => {
    const request = get("https://registry.npmjs.org/cinecode/latest", { timeout: 3000 }, (response) => {
      let body = "";
      response.on("data", (chunk) => { body += chunk.toString(); });
      response.on("end", () => {
        try {
          const parsed = JSON.parse(body) as { version?: string };
          resolvePromise(parsed.version ?? null);
        } catch {
          resolvePromise(null);
        }
      });
    });
    request.on("error", () => resolvePromise(null));
    request.on("timeout", () => {
      request.destroy();
      resolvePromise(null);
    });
  });
}

function compareVersions(left: string, right: string): number {
  const parse = (value: string): number[] => value.replace(/^v/, "").split(".").map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export async function checkForUpgrade(currentVersion = CINECODE_VERSION): Promise<UpgradeInfo> {
  const latestVersion = await fetchLatestVersion();
  if (!latestVersion) return { currentVersion, latestVersion: currentVersion, hasUpgrade: false, reachable: false };
  const hasUpgrade = compareVersions(latestVersion, currentVersion) > 0;
  return {
    currentVersion,
    latestVersion,
    hasUpgrade,
    reachable: true,
    changelogUrl: hasUpgrade ? "https://github.com/Mantu01/cinecode/releases" : undefined,
    breakingChanges: hasUpgrade && latestVersion.split(".")[0] !== currentVersion.split(".")[0]
      ? ["Major version bump — review the migration guide before upgrading."]
      : undefined,
  };
}

function parseSchemaVer(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.trim().replace(/^v/i, "");
  const num = Number(cleaned);
  if (!Number.isInteger(num) || num < 1 || num > SCHEMA_VERSION) {
    throw createError(ErrorCode.CC1004, { version: raw, expected: String(SCHEMA_VERSION) });
  }
  return num;
}

function locateUpgradeConfig(options: UpgradeCommandOptions): string | null {
  if (options.config || options.root) {
    const loc = resolveProjectLocation({ root: options.root, config: options.config });
    return loc.configPath || null;
  }
  return findConfigUpward(process.cwd());
}

export async function upgradeCommand(options: UpgradeCommandOptions = {}): Promise<void> {
  const targetUrl = "https://registry.npmjs.org/cinecode/latest";
  const fromVer = parseSchemaVer(options.from);
  const toVer = parseSchemaVer(options.to);
  const configPath = locateUpgradeConfig(options);

  if ((options.write || options.dryRun) && !configPath) {
    throw createError(ErrorCode.CC1003, {
      key: "config",
      path: options.config ?? options.root ?? process.cwd(),
      reason: "No Cinecode config file found to migrate",
    });
  }

  let migrationsApplied: string[] = [];
  let changedFiles: string[] = [];
  let diff: ConfigDiffEntry[] = [];
  let originalVersion: number | undefined;
  let targetVersion: number | undefined;
  let modified = false;

  if (configPath) {
    const shouldWrite = options.write === true && options.dryRun !== true;
    const engine = new ConfigMigrationEngine();
    const migration = engine.migrate(configPath, { dryRun: !shouldWrite });
    if (fromVer !== undefined && fromVer !== migration.originalVersion) {
      throw createError(ErrorCode.CC1004, { version: String(migration.originalVersion), expected: String(fromVer) });
    }
    if (toVer !== undefined && toVer < migration.originalVersion) {
      throw createError(ErrorCode.CC1004, { version: String(toVer), expected: String(SCHEMA_VERSION) });
    }
    originalVersion = migration.originalVersion;
    targetVersion = migration.targetVersion;
    modified = migration.modified;
    diff = migration.diff;
    migrationsApplied = migration.appliedSteps.flatMap((step) => step.changes);
    changedFiles = shouldWrite && migration.modified ? [configPath] : [];
    if (shouldWrite) {
      upsertAgentBootloader(dirname(configPath));
    }
  }

  const migrationFields = {
    ...(configPath ? { configPath, originalVersion, targetVersion, modified } : {}),
    migrationsApplied,
    changedFiles,
    diff,
    write: options.write === true && options.dryRun !== true,
    dryRun: options.dryRun === true,
  };

  if (!options.confirm) {
    runReport.result({
      currentVersion: CINECODE_VERSION,
      requiresConfirm: true,
      networkTarget: targetUrl,
      ...migrationFields,
    });
    if (!runReport.isMachine()) {
      runReport.diagnostic(`Current version: ${CINECODE_VERSION}`);
      if (configPath) {
        if (migrationsApplied.length > 0) {
          const verb = options.write && !options.dryRun ? "Migrated" : "Pending migration";
          runReport.diagnostic(`${verb} ${configPath} (v${originalVersion} -> v${targetVersion}):`);
          for (const change of migrationsApplied) runReport.diagnostic(`  - ${change}`);
          if (options.write !== true || options.dryRun === true) {
            runReport.diagnostic("Dry run only. Run `cinecode upgrade --write` to apply changes.");
          }
        } else {
          runReport.diagnostic(`Config ${configPath} is already at schemaVersion ${targetVersion}.`);
        }
      }
      runReport.diagnostic(`Upgrade check plan: GET ${targetUrl}`);
      runReport.diagnostic("No network access performed. Rerun `cinecode upgrade --confirm` to check for a newer release.");
    }
    return;
  }

  const info = await checkForUpgrade();
  const npmUpgradeCmd = "npm i -g cinecode";
  const checkFailed = !info.reachable;
  runReport.result({
    currentVersion: info.currentVersion,
    latestVersion: checkFailed ? undefined : info.latestVersion,
    hasUpgrade: info.hasUpgrade,
    upToDate: !info.hasUpgrade,
    checkFailed,
    upgradeCommand: info.hasUpgrade ? npmUpgradeCmd : undefined,
    changelogUrl: info.changelogUrl,
    breakingChanges: info.breakingChanges,
    networkTarget: targetUrl,
    ...migrationFields,
  });
  if (!runReport.isMachine()) {
    runReport.diagnostic(`Current version: ${info.currentVersion}`);
    if (checkFailed) {
      runReport.diagnostic("Could not reach the npm registry; upgrade status unknown.");
      return;
    }
    runReport.diagnostic(`Latest version:  ${info.latestVersion}`);
    if (!info.hasUpgrade) {
      runReport.diagnostic("You are up to date.");
      return;
    }
    runReport.diagnostic(`Upgrade available (v${info.latestVersion}). Run ${npmUpgradeCmd} to update.`);
    if (info.changelogUrl) runReport.diagnostic(`Changelog: ${info.changelogUrl}`);
    for (const change of info.breakingChanges ?? []) runReport.diagnostic(`⚠ ${change}`);
  }
}
