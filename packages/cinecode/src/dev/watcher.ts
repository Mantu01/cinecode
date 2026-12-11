import { existsSync, readFileSync, readdirSync, statSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { CONFIG_FILENAMES } from "../config/project.js";
import { canonicalPathIdentity } from "../media/paths.js";

export interface ProjectWatcherOptions {
  readonly rootDir: string;
  readonly sourceDir: string;
  readonly mediaDir?: string;
  readonly entryPath?: string;
  readonly configPath?: string;
  readonly additionalFiles?: readonly string[];
  readonly onChange: (files: readonly string[]) => void;
  readonly onFallback?: (reason: string) => void;
  readonly debounceMs?: number;
  readonly forcePolling?: boolean;
}

const ACTIVE_POLL_MS = 250;
const IDLE_POLL_MS = 500;
const ACTIVE_WINDOW_MS = 5000;

function isWslDrvFs(rootDir: string): boolean {
  if (process.platform !== "linux") return false;
  if (!rootDir.startsWith("/mnt/")) return false;
  try {
    const procVer = readFileSync("/proc/version", "utf8");
    return /microsoft|wsl/i.test(procVer);
  } catch {
    return false;
  }
}

function collectStatSnapshot(dirs: readonly string[], files: ReadonlySet<string>): Map<string, string> {
  const snap = new Map<string, string>();
  const recordFile = (filePath: string): void => {
    try {
      const st = statSync(filePath);
      if (st.isFile()) snap.set(resolve(filePath), `${st.mtimeMs}:${st.size}`);
    } catch {
      // Note: handled: deleted or transient atomic-save file disappears cleanly on next poll
    }
  };
  const walkDir = (dir: string, depth: number): void => {
    if (depth > 8 || !existsSync(dir)) return;
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".cinecode") continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walkDir(full, depth + 1);
        else if (entry.isFile()) recordFile(full);
      }
    } catch {
      // Note: handled: unreadable directory skipped cleanly
    }
  };
  for (const dir of dirs) walkDir(dir, 0);
  for (const f of files) recordFile(f);
  return snap;
}

/** Resilient file watcher watching parent dirs for atomic saves with ENOSPC/WSL polling fallback. */
export class ProjectWatcher {
  private readonly options: ProjectWatcherOptions;
  readonly watchers: FSWatcher[] = [];
  private readonly dirTargets = new Map<string, Set<string>>();
  private readonly trackedFiles = new Set<string>();
  private readonly watchedDirs: string[] = [];
  private pendingFiles = new Set<string>();
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollSnapshot = new Map<string, string>();
  private lastActivityAt = 0;
  private pollingMode = false;
  private fallbackNotified = false;
  private closed = false;

  constructor(options: ProjectWatcherOptions) {
    this.options = options;
  }

  isPollingFallback(): boolean {
    return this.pollingMode;
  }

  start(): void {
    if (this.closed) return;
    const sourceDir = resolve(this.options.rootDir, this.options.sourceDir);
    const mediaDir = this.options.mediaDir ? resolve(this.options.rootDir, this.options.mediaDir) : null;
    if (existsSync(sourceDir)) this.watchedDirs.push(sourceDir);
    if (mediaDir && existsSync(mediaDir)) this.watchedDirs.push(mediaDir);

    const exactFiles = new Set<string>();
    if (this.options.configPath) {
      exactFiles.add(resolve(this.options.configPath));
    } else {
      for (const name of CONFIG_FILENAMES) {
        const candidate = resolve(this.options.rootDir, name);
        if (existsSync(candidate)) exactFiles.add(candidate);
      }
    }
    if (this.options.entryPath) exactFiles.add(resolve(this.options.rootDir, this.options.entryPath));
    for (const f of this.options.additionalFiles ?? []) exactFiles.add(resolve(this.options.rootDir, f));

    for (const file of exactFiles) {
      this.trackedFiles.add(file);
      const parent = dirname(file);
      let targets = this.dirTargets.get(parent);
      if (!targets) {
        targets = new Set<string>();
        this.dirTargets.set(parent, targets);
      }
      targets.add(file);
    }

    if (this.options.forcePolling || isWslDrvFs(resolve(this.options.rootDir))) {
      this.enablePolling("WSL2 /mnt bind-mount or forced polling requested");
      return;
    }

    if (existsSync(sourceDir)) this.watchTree(sourceDir);
    if (mediaDir && existsSync(mediaDir)) this.watchTree(mediaDir);
    for (const [parentDir, targets] of this.dirTargets) {
      if (existsSync(parentDir)) this.watchParentDirectory(parentDir, targets);
    }
  }

  private watchTree(dir: string): void {
    try {
      const watcher = watch(dir, { recursive: true }, (_event, filename) => {
        if (!filename) {
          this.schedule(dir);
          return;
        }
        const raw = filename.toString();
        if (raw.includes(".cinecode") || raw.includes("node_modules")) return;
        this.schedule(resolve(dir, raw));
      });
      watcher.on("error", (err: NodeJS.ErrnoException) => this.handleWatcherError(err));
      this.watchers.push(watcher);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOSPC" || code === "EMFILE") {
        this.enablePolling(`Native filesystem watcher limit (${code})`);
      }
    }
  }

  private watchParentDirectory(parentDir: string, targets: ReadonlySet<string>): void {
    try {
      const targetByBase = new Map<string, string>();
      for (const full of targets) {
        targetByBase.set(canonicalPathIdentity(basename(full)), full);
      }
      const watcher = watch(parentDir, (_event, filename) => {
        if (!filename) {
          for (const full of targets) this.schedule(full);
          return;
        }
        const matched = targetByBase.get(canonicalPathIdentity(basename(filename.toString())));
        if (matched) this.schedule(matched);
      });
      watcher.on("error", (err: NodeJS.ErrnoException) => this.handleWatcherError(err));
      this.watchers.push(watcher);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOSPC" || code === "EMFILE") {
        this.enablePolling(`Native filesystem watcher limit (${code})`);
      }
    }
  }

  private handleWatcherError(err: NodeJS.ErrnoException): void {
    if (err.code === "ENOSPC" || err.code === "EMFILE" || err.code === "EPERM") {
      this.enablePolling(`Filesystem watcher error (${err.code})`);
    }
  }

  enablePolling(reason: string): void {
    if (this.closed || this.pollingMode) return;
    this.pollingMode = true;
    this.closeNativeWatchers();
    this.pollSnapshot = collectStatSnapshot(this.watchedDirs, this.trackedFiles);
    this.lastActivityAt = Date.now();
    if (!this.fallbackNotified) {
      this.fallbackNotified = true;
      this.options.onFallback?.(`${reason}; falling back to adaptive stat polling (${ACTIVE_POLL_MS}-${IDLE_POLL_MS}ms).`);
    }
    this.schedulePollTick();
  }

  private schedulePollTick(): void {
    if (this.closed || !this.pollingMode) return;
    const isWarm = Date.now() - this.lastActivityAt < ACTIVE_WINDOW_MS;
    const delay = isWarm ? ACTIVE_POLL_MS : IDLE_POLL_MS;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      if (this.closed || !this.pollingMode) return;
      const nextSnap = collectStatSnapshot(this.watchedDirs, this.trackedFiles);
      const changed: string[] = [];
      for (const [file, sig] of nextSnap) {
        if (this.pollSnapshot.get(file) !== sig) changed.push(file);
      }
      for (const oldFile of this.pollSnapshot.keys()) {
        if (!nextSnap.has(oldFile)) changed.push(oldFile);
      }
      this.pollSnapshot = nextSnap;
      if (changed.length > 0) {
        this.lastActivityAt = Date.now();
        for (const f of changed) this.schedule(f);
      }
      this.schedulePollTick();
    }, delay);
  }

  private schedule(filePath: string): void {
    if (this.closed) return;
    this.pendingFiles.add(resolve(filePath));
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    const delay = this.options.debounceMs ?? 60;
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      if (this.closed || this.pendingFiles.size === 0) return;
      const files = [...this.pendingFiles];
      this.pendingFiles.clear();
      this.options.onChange(files);
    }, delay);
  }

  private closeNativeWatchers(): void {
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // Note: handled: watcher might already be closed
      }
    }
    this.watchers.length = 0;
  }

  close(): void {
    this.closed = true;
    this.pollingMode = false;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.pendingFiles.clear();
    this.dirTargets.clear();
    this.trackedFiles.clear();
    this.closeNativeWatchers();
  }
}
