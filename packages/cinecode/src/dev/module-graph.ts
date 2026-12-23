import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type { Composition } from "../core/types/index.js";
import type { CharacterEntry, ManifestEntryBase, MotionEntry } from "../core/types/manifest.js";
import { getTrackedReverseDeps, normalizeHmrTarget } from "../loader/hmr-state.js";
import { isInsideDir, resolveProjectRelativePath } from "../loader/resolve-specifier.js";
import type { ManifestProject } from "../manifest/index.js";
import { classifyDevNode, computeStudioCapabilities, type StudioCapabilities } from "./capabilities.js";
import type { DevNode, DevNodeKind } from "./types.js";
import { extractAstModuleDependencies } from "./ast-deps.js";
import { recordPendingImportWaiter, VIRTUAL_MEDIA_URL } from "../loader/index.js";

export class ModuleGraph {
  readonly nodes: DevNode[];
  readonly capabilities: StudioCapabilities;
  readonly characters: readonly CharacterEntry[];
  readonly motions: readonly MotionEntry[];
  private readonly directByFile = new Map<string, DevNode[]>();
  private readonly reverseDeps = new Map<string, Set<string>>();
  private readonly mediaByFile = new Map<string, Set<string>>();
  private readonly filesByNode = new Map<string, string[]>();
  private readonly rootDir: string;
  private readonly maxTrackedFiles = 500;

  constructor(
    project: ManifestProject,
    rootDir: string,
    compositionsById?: ReadonlyMap<string, Composition>,
  ) {
    this.rootDir = rootDir;
    this.characters = project.manifest?.characters ?? [];
    this.motions = project.manifest?.motions ?? [];
    const manifestDir = project.entryPath ? dirname(project.entryPath) : rootDir;
    const rawEntries: Array<{
      readonly id: string;
      readonly manifestKind: "image" | "audio" | "scene" | "timeline";
      readonly file: string;
      readonly name: string;
      readonly outputFormats: string[];
      readonly hasAudioRef: boolean;
      readonly sceneRefs?: readonly string[];
    }> = [];

    const collect = (
      manifestKind: "image" | "audio" | "scene" | "timeline",
      entries: readonly ManifestEntryBase[] | undefined,
    ): void => {
      for (const entry of entries ?? []) {
        const rec = entry as ManifestEntryBase & {
          format?: string;
          audioRef?: readonly string[];
          sceneRefs?: readonly string[];
          src?: string;
        };
        const filePath = rec.file
          ? resolve(manifestDir, rec.file)
          : manifestKind === "timeline" && rec.sceneRefs?.length && project.entryPath
            ? resolve(project.entryPath)
            : manifestKind === "audio" && rec.src
              ? resolve(rootDir, project.config?.mediaDir ?? "./media", rec.src)
              : null;
        if (!filePath) continue;
        const formats: string[] = [];
        if (rec.format) formats.push(rec.format);
        else if (manifestKind === "timeline" && project.config?.render?.format) {
          formats.push(project.config.render.format);
        }
        rawEntries.push({
          id: entry.id,
          manifestKind,
          file: filePath,
          name: entry.name ?? entry.id,
          outputFormats: formats,
          hasAudioRef: Boolean(rec.audioRef?.length),
          sceneRefs: rec.sceneRefs,
        });
      }
    };

    collect("image", project.manifest?.images);
    collect("audio", project.manifest?.audio);
    collect("scene", project.manifest?.scenes);
    collect("timeline", project.manifest?.timelines);

    const tempNodes: DevNode[] = rawEntries.map((e) => ({
      id: e.id,
      kind: e.manifestKind,
      manifestKind: e.manifestKind,
      file: e.file,
      name: e.name,
    }));

    this.nodes = tempNodes;
    for (const node of tempNodes) {
      const list = this.directByFile.get(node.file) ?? [];
      list.push(node);
      this.directByFile.set(node.file, list);
    }

    this.buildTransitiveGraph(rootDir, rawEntries);

    const classified: DevNode[] = rawEntries.map((e) => {
      const comp = compositionsById?.get(e.id);
      const tracked = this.filesByNode.get(e.id) ?? [e.file];
      const info = classifyDevNode(e.manifestKind, {
        composition: comp,
        files: tracked,
        outputFormats: e.outputFormats,
        hasAudioRef: e.hasAudioRef,
      });
      return {
        id: e.id,
        kind: info.kind,
        manifestKind: info.manifestKind,
        primaryMode: info.primaryMode,
        capabilities: info.capabilities,
        file: e.file,
        name: e.name,
      };
    });

    this.nodes = classified;
    this.directByFile.clear();
    for (const node of classified) {
      const list = this.directByFile.get(node.file) ?? [];
      list.push(node);
      this.directByFile.set(node.file, list);
    }

    this.capabilities = computeStudioCapabilities(project, compositionsById, this.filesByNode);
  }

  private addReverseEdge(targetFile: string, parentFile: string): void {
    let dependents = this.reverseDeps.get(targetFile);
    if (!dependents) {
      dependents = new Set<string>();
      this.reverseDeps.set(targetFile, dependents);
    }
    dependents.add(parentFile);
  }

  private buildTransitiveGraph(
    rootDir: string,
    rawEntries: ReadonlyArray<{ readonly id: string; readonly file: string; readonly sceneRefs?: readonly string[] }>,
  ): void {
    const entryById = new Map(rawEntries.map((e) => [e.id.toLowerCase(), e]));
    for (const e of rawEntries) {
      for (const ref of e.sceneRefs ?? []) {
        const scene = entryById.get(ref.toLowerCase());
        if (scene && scene.file !== e.file) this.addReverseEdge(scene.file, e.file);
      }
    }

    const astCache = new Map<string, ReturnType<typeof extractAstModuleDependencies>>();
    for (const node of this.nodes) {
      const visited = new Set<string>();
      const queue: string[] = existsSync(node.file) ? [node.file] : [];
      const nodeFiles: string[] = [node.file];

      while (queue.length > 0 && visited.size < this.maxTrackedFiles) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        visited.add(current);
        if (!nodeFiles.includes(current)) nodeFiles.push(current);

        try {
          let deps = astCache.get(current);
          if (!deps) {
            const source = readFileSync(current, "utf-8");
            deps = extractAstModuleDependencies(current, source, rootDir);
            astCache.set(current, deps);
          }
          for (const specifier of deps.specifiers) {
            if (specifier === "cinecode:media") {
              this.addReverseEdge(VIRTUAL_MEDIA_URL, current);
              continue;
            }
            if (!specifier.startsWith("./") && !specifier.startsWith("../") && specifier !== "." && specifier !== "..") {
              continue;
            }
            const resolvedPath = resolveProjectRelativePath(current, specifier);
            if (resolvedPath && isInsideDir(rootDir, resolvedPath)) {
              this.addReverseEdge(resolvedPath, current);
              if (!visited.has(resolvedPath)) queue.push(resolvedPath);
            } else if (!resolvedPath) {
              recordPendingImportWaiter(current, specifier);
            }
          }
          for (const rawMedia of deps.mediaRefs) {
            this.registerMediaReference(rawMedia, node.id);
          }
        // Note: handled: best-effort operation; failure is non-fatal
        } catch {
          // Note: unreadable or binary file
        }
      }
      this.filesByNode.set(node.id, nodeFiles);
    }
  }

  registerMediaReference(mediaFilePath: string, nodeId: string): void {
    const abs = resolve(mediaFilePath);
    const base = basename(mediaFilePath);
    for (const key of [abs, base]) {
      let set = this.mediaByFile.get(key);
      if (!set) {
        set = new Set<string>();
        this.mediaByFile.set(key, set);
      }
      set.add(nodeId);
    }
  }

  nodesUsingMedia(mediaFilePath: string): readonly string[] {
    const abs = resolve(mediaFilePath);
    const base = basename(mediaFilePath);
    const set = new Set<string>();
    for (const id of this.mediaByFile.get(abs) ?? []) set.add(id);
    for (const id of this.mediaByFile.get(base) ?? []) set.add(id);
    return [...set];
  }

  getStaticReverseDeps(): ReadonlyMap<string, ReadonlySet<string>> {
    return this.reverseDeps;
  }

  /** Returns all DevNodes transitively affected by changes to `file`. */
  affected(file: string): DevNode[] {
    const target = normalizeHmrTarget(file);
    const affectedFiles = new Set<string>([target, resolve(file)]);
    const queue = [target];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const dependents of [this.reverseDeps.get(curr), getTrackedReverseDeps(curr)]) {
        if (!dependents) continue;
        for (const dep of dependents) {
          const normDep = normalizeHmrTarget(dep);
          if (!affectedFiles.has(normDep)) {
            affectedFiles.add(normDep);
            affectedFiles.add(resolve(dep));
            queue.push(normDep);
          }
        }
      }
    }

    const resultNodes: DevNode[] = [];
    const seenNodeIds = new Set<string>();
    for (const f of affectedFiles) {
      for (const node of this.directByFile.get(f) ?? []) {
        if (!seenNodeIds.has(node.id)) {
          seenNodeIds.add(node.id);
          resultNodes.push(node);
        }
      }
    }
    return resultNodes;
  }

  get(id: string): DevNode | undefined {
    return this.nodes.find((node) => node.id === id);
  }

  getByKind(kind: DevNodeKind): DevNode[] {
    return this.nodes.filter((node) => node.kind === kind || node.manifestKind === kind);
  }

  allTrackedFiles(): readonly string[] {
    const all = new Set<string>();
    for (const node of this.nodes) all.add(node.file);
    for (const c of this.characters) if (c.file) all.add(resolve(this.rootDir, c.file));
    for (const m of this.motions) if (m.file) all.add(resolve(this.rootDir, m.file));
    for (const f of this.reverseDeps.keys()) all.add(f);
    for (const [child, parents] of getTrackedReverseDeps()) {
      if (!child.startsWith("cinecode-media://") && isInsideDir(this.rootDir, child)) all.add(child);
      for (const p of parents) {
        if (!p.startsWith("cinecode-media://") && isInsideDir(this.rootDir, p)) all.add(p);
      }
    }
    return [...all];
  }
}
