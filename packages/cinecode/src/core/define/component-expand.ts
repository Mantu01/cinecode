import { createError, ErrorCode } from "../../errors/index.js";
import type { Clip, ComponentClip, GroupClip, Timeline, VisualClip } from "../types/index.js";
import type { ComponentDef } from "./definitions.js";

const componentRegistry = new Map<string, ComponentDef<Record<string, unknown>>>();

export function registerComponentDef<P>(def: ComponentDef<P>): void {
  componentRegistry.set(def.name, def as unknown as ComponentDef<Record<string, unknown>>);
}

export function resolveComponentDef(ref: string): ComponentDef<Record<string, unknown>> | undefined {
  return componentRegistry.get(ref);
}

export function listComponentDefs(): readonly string[] {
  return [...componentRegistry.keys()].sort();
}

function isAudioClipEntry(clip: Clip): boolean {
  return clip.type === "audio" || clip.type === "sound" || clip.type === "tts";
}

function resolveOffsetSeconds(val: number | string | undefined): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  return 0;
}

export interface ExpandedComponent {
  readonly group: GroupClip;
  readonly audio: readonly Clip[];
}

/**
 * Expands a `ComponentClip` (from embedded `timeline` or registered `defineComponent`) into a
 * scoped `GroupClip` plus hoisted audio clips. Returns `null` when unresolved.
 */
export function expandComponentClip(clip: ComponentClip, depth = 0): ExpandedComponent | null {
  if (depth > 16) {
    throw createError(ErrorCode.CC3007, {
      kind: "component",
      id: clip.ref,
      available: "acyclic component definition",
    });
  }

  let timeline: Timeline | undefined = clip.timeline;
  if (!timeline) {
    const def = resolveComponentDef(clip.ref);
    if (!def) return null;
    timeline = def.build(clip.props ?? {});
  }

  const visuals: Clip[] = [];
  const audio: Clip[] = [];
  const baseStart = resolveOffsetSeconds(clip.start);

  for (const track of timeline.tracks) {
    const trackOpacity = typeof track.opacity === "number" ? track.opacity : 1;
    for (const rawChild of track.clips) {
      const child = rawChild as Clip;
      if (track.kind === "audio" || isAudioClipEntry(child)) {
        const childStart = resolveOffsetSeconds((child as { start?: number | string }).start);
        audio.push({ ...child, start: baseStart + childStart } as Clip);
        continue;
      }
      let visual = child as VisualClip;
      if (visual.type === "component") {
        const nested = expandComponentClip(visual, depth + 1);
        if (!nested) return null;
        for (const a of nested.audio) {
          const aStart = resolveOffsetSeconds((a as { start?: number | string }).start);
          audio.push({ ...a, start: baseStart + aStart } as Clip);
        }
        visual = nested.group;
      }
      if (trackOpacity < 1) {
        visuals.push({ ...visual, opacity: (visual.opacity ?? 1) * trackOpacity } as Clip);
      } else {
        visuals.push(visual as Clip);
      }
    }
  }

  const rest: Record<string, unknown> = { ...(clip as unknown as Record<string, unknown>) };
  delete rest.ref;
  delete rest.props;
  delete rest.timeline;

  const group: GroupClip = {
    ...(rest as Omit<ComponentClip, "type" | "ref" | "props" | "timeline">),
    type: "group",
    children: visuals,
  };

  return { group, audio };
}

