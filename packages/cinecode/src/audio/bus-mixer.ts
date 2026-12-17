import type { AnyTrack, AudioBus, Composition } from "../core/types/index.js";
import type { AudioTrackState } from "./types.js";
import type { ChannelLayout } from "./channels.js";
import { mixTrackBlock, type SidechainPair } from "./mixer-block.js";
import { applyBusProcessors, compileBusEffects, type BusProcessor } from "./bus-effects.js";

export interface ResolvedAudioTrackContext {
  readonly muted: boolean;
  readonly solo: boolean;
  readonly busId: string;
}

/** Resolves effective mute, solo, and bus routing for an audio track across ancestor folder tracks. */
export function resolveAudioTrackContext(
  composition: Composition,
  track: AnyTrack,
): ResolvedAudioTrackContext {
  const tracks = composition.rootTimeline.tracks;
  const byKey = new Map<string, AnyTrack>();
  for (const t of tracks) {
    if (t.id) byKey.set(t.id, t);
  }
  for (const t of tracks) {
    if (t.name && !byKey.has(t.name)) byKey.set(t.name, t);
  }

  let muted = track.muted === true;
  let solo = track.solo === true;
  let busId = track.busId;
  const seen = new Set<AnyTrack>([track]);
  let cursor = track;

  while (cursor.parentTrackId) {
    const parent = byKey.get(cursor.parentTrackId);
    if (!parent || seen.has(parent)) break;
    seen.add(parent);
    if (parent.muted === true) muted = true;
    if (parent.solo === true) solo = true;
    if (busId === undefined && parent.busId !== undefined) busId = parent.busId;
    cursor = parent;
  }

  return { muted, solo, busId: busId ?? "master" };
}

interface BusNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly gain: number;
  readonly pan: number;
  readonly mute: boolean;
  readonly solo: boolean;
  readonly children: BusNode[];
  readonly processors: BusProcessor[];
  readonly scratch: Float32Array;
  depth: number;
  effectiveActive: boolean;
  effectivelyMuted: boolean;
}

export interface BusMixEngine {
  isTrackActive(track: AudioTrackState): boolean;
  processBlock(
    outScratch: Float32Array,
    blockStart: number,
    frames: number,
    channels: number,
    audibleTracks: readonly AudioTrackState[],
    pairs: readonly SidechainPair[],
    pairGains: readonly Float32Array[],
    pairLookup: ReadonlyMap<string, number>,
    surroundLayout: ChannelLayout | undefined,
    trackScratch: Float32Array,
  ): void;
}

/** Creates a deterministic bottom-up hierarchical bus mixing engine for streaming & full mixes. */
export function createBusMixEngine(
  tracks: readonly AudioTrackState[],
  buses: readonly AudioBus[] | undefined,
  sampleRate: number,
  channels: number,
  blockFrames: number,
): BusMixEngine {
  const nodes = new Map<string, BusNode>();
  const bufLen = blockFrames * channels;

  const ensureMasterSpec = buses?.find((b) => b.id === "master");
  nodes.set("master", {
    id: "master",
    parentId: null,
    gain: ensureMasterSpec?.gain ?? 1,
    pan: ensureMasterSpec?.pan ?? 0,
    mute: ensureMasterSpec?.mute === true,
    solo: ensureMasterSpec?.solo === true,
    children: [],
    processors: compileBusEffects(ensureMasterSpec?.effects, sampleRate, channels),
    scratch: new Float32Array(bufLen),
    depth: 0,
    effectiveActive: true,
    effectivelyMuted: false,
  });

  for (const bus of buses ?? []) {
    if (bus.id === "master" || nodes.has(bus.id)) continue;
    nodes.set(bus.id, {
      id: bus.id,
      parentId: bus.parentBusId ?? "master",
      gain: bus.gain ?? 1,
      pan: bus.pan ?? 0,
      mute: bus.mute === true,
      solo: bus.solo === true,
      children: [],
      processors: compileBusEffects(bus.effects, sampleRate, channels),
      scratch: new Float32Array(bufLen),
      depth: 0,
      effectiveActive: true,
      effectivelyMuted: false,
    });
  }

  const createsCycle = (child: BusNode, parent: BusNode): boolean => {
    const stack: BusNode[] = [child];
    const seen = new Set<BusNode>();
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === parent) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const c of cur.children) stack.push(c);
    }
    return false;
  };

  for (const node of nodes.values()) {
    if (node.id === "master") continue;
    const candidate = node.parentId && nodes.has(node.parentId) ? nodes.get(node.parentId)! : nodes.get("master")!;
    const parent = createsCycle(node, candidate) ? nodes.get("master")! : candidate;
    if (parent !== node) parent.children.push(node);
  }

  const soloedTrackBuses = new Set<string>();
  let anySolo = tracks.some((t) => !t.muted && t.solo === true);
  for (const t of tracks) {
    if (!t.muted && t.solo === true) {
      const bId = t.busId && nodes.has(t.busId) ? t.busId : "master";
      soloedTrackBuses.add(bId);
    }
  }
  for (const node of nodes.values()) {
    if (!node.mute && node.solo) anySolo = true;
  }

  const walkVisited = new Set<BusNode>();
  const walkTopDown = (node: BusNode, depth: number, parentMuted: boolean, parentSolo: boolean): boolean => {
    if (walkVisited.has(node)) return false;
    walkVisited.add(node);
    node.depth = depth;
    const branchMuted = parentMuted || node.mute;
    node.effectivelyMuted = branchMuted;
    const selfSolo = parentSolo || (!branchMuted && (node.solo || soloedTrackBuses.has(node.id)));
    let childSolo = false;
    for (const child of node.children) {
      if (walkTopDown(child, depth + 1, branchMuted, parentSolo || (!branchMuted && node.solo))) {
        childSolo = true;
      }
    }
    const soloKept = !anySolo || selfSolo || childSolo;
    node.effectiveActive = !branchMuted && soloKept;
    return !branchMuted && (node.solo || childSolo || soloedTrackBuses.has(node.id));
  };
  const master = nodes.get("master")!;
  walkTopDown(master, 0, false, false);

  const busAllowsSolo = new Set<string>();
  const soloVisited = new Set<BusNode>();
  const markBusSoloAncestors = (node: BusNode, inheritedSolo: boolean): void => {
    if (soloVisited.has(node)) return;
    soloVisited.add(node);
    const activeSolo = inheritedSolo || (!node.effectivelyMuted && node.solo);
    if (activeSolo && !node.effectivelyMuted) busAllowsSolo.add(node.id);
    for (const child of node.children) markBusSoloAncestors(child, activeSolo);
  };
  markBusSoloAncestors(master, false);

  const resolveBus = (track: AudioTrackState): BusNode => {
    return track.busId && nodes.has(track.busId) ? nodes.get(track.busId)! : master;
  };

  const isTrackActive = (track: AudioTrackState): boolean => {
    if (track.muted) return false;
    const targetBus = resolveBus(track);
    if (targetBus.effectivelyMuted || !targetBus.effectiveActive) return false;
    if (!anySolo) return true;
    return track.solo === true || busAllowsSolo.has(targetBus.id);
  };

  const bottomUp = [...nodes.values()].sort((a, b) => b.depth - a.depth);

  return {
    isTrackActive,
    processBlock(
      outScratch,
      blockStart,
      frames,
      chCount,
      audibleTracks,
      pairs,
      pairGains,
      pairLookup,
      surroundLayout,
      trackScratch,
    ) {
      const span = frames * chCount;
      for (const bus of bottomUp) {
        if (bus.effectiveActive) bus.scratch.fill(0, 0, span);
      }

      for (const track of audibleTracks) {
        if (!isTrackActive(track)) continue;
        const targetBus = resolveBus(track);
        const curveIndex = pairLookup.get(track.id);
        mixTrackBlock(
          track,
          targetBus.scratch,
          blockStart,
          frames,
          chCount,
          curveIndex === undefined ? undefined : pairGains[curveIndex],
          surroundLayout,
          trackScratch,
        );
      }

      for (const bus of bottomUp) {
        if (!bus.effectiveActive) continue;
        const buf = bus.scratch;
        if (bus.processors.length > 0) {
          applyBusProcessors(buf, frames, chCount, bus.processors);
        }
        const gain = Number.isFinite(bus.gain) ? bus.gain : 1;
        const pan = Math.max(-1, Math.min(1, bus.pan));
        const panL = chCount >= 2 && pan > 0 ? Math.cos((pan * Math.PI) / 2) : 1;
        const panR = chCount >= 2 && pan < 0 ? Math.cos((-pan * Math.PI) / 2) : 1;

        if (bus.id === "master") {
          if (chCount === 2 && (panL !== 1 || panR !== 1)) {
            for (let f = 0; f < frames; f++) {
              const i = f * 2;
              outScratch[i] = buf[i]! * gain * panL;
              outScratch[i + 1] = buf[i + 1]! * gain * panR;
            }
          } else {
            for (let i = 0; i < span; i++) outScratch[i] = buf[i]! * gain;
          }
          continue;
        }

        const parent = bus.parentId && nodes.has(bus.parentId) ? nodes.get(bus.parentId)! : master;
        if (!parent.effectiveActive) continue;
        const pBuf = parent.scratch;
        if (chCount === 2 && (panL !== 1 || panR !== 1)) {
          for (let f = 0; f < frames; f++) {
            const i = f * 2;
            pBuf[i] = pBuf[i]! + buf[i]! * gain * panL;
            pBuf[i + 1] = pBuf[i + 1]! + buf[i + 1]! * gain * panR;
          }
        } else {
          for (let i = 0; i < span; i++) {
            pBuf[i] = pBuf[i]! + buf[i]! * gain;
          }
        }
      }
      void pairs;
    },
  };
}
