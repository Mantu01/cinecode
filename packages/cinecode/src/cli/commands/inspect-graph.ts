import type { Clip, Composition } from "../../core/types/index.js";

type GraphNodeKind = "media" | "audio" | "shader" | "scene3d" | "output";

interface GraphNode {
  readonly id: string;
  readonly label: string;
  readonly type: GraphNodeKind;
}

interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly label: string;
}

function nodeKindForClip(clip: Clip): GraphNodeKind {
  if (clip.type === "audio" || clip.type === "sound" || clip.type === "tts") return "audio";
  if (clip.type === "model3d" || clip.type === "text3d" || clip.type === "multiCamera") return "scene3d";
  return "media";
}

function dotFillForKind(kind: GraphNodeKind): string {
  switch (kind) {
    case "media":
      return "#63b3ed";
    case "audio":
      return "#b794f4";
    case "shader":
      return "#fc8181";
    case "scene3d":
      return "#f6ad55";
    case "output":
      return "#68d391";
  }
}

function collectClipsWithinDepth(
  clips: readonly Clip[],
  currentDepth: number,
  maxDepth: number,
  out: Array<{ clip: Clip; depth: number; parentId?: string }>,
  parentId?: string,
): void {
  for (const clip of clips) {
    out.push({ clip, depth: currentDepth, parentId });
    if (currentDepth >= maxDepth) continue;
    const nodeId = `clip_${out.length - 1}`;
    if (clip.type === "group") {
      collectClipsWithinDepth(clip.children, currentDepth + 1, maxDepth, out, nodeId);
    } else if (clip.type === "scene" && clip.timeline) {
      for (const track of clip.timeline.tracks) {
        collectClipsWithinDepth(track.clips as readonly Clip[], currentDepth + 1, maxDepth, out, nodeId);
      }
    }
  }
}

export function generateDeepGraph(
  composition: Composition,
  format: "dot" | "mermaid" | "ascii" = "ascii",
  maxDepth = 3,
): string {
  const effectiveDepth = Number.isFinite(maxDepth) && maxDepth >= 1 ? Math.floor(maxDepth) : 3;
  const entries: Array<{ clip: Clip; depth: number; parentId?: string }> = [];
  for (const track of composition.rootTimeline.tracks) {
    collectClipsWithinDepth(track.clips as readonly Clip[], 1, effectiveDepth, entries);
  }
  const nodes: GraphNode[] = [{ id: "out_muxer", label: "Final Muxer / Output", type: "output" }];
  const edges: GraphEdge[] = [];

  entries.forEach(({ clip: c, depth, parentId }, idx) => {
    const cId = `clip_${idx}`;
    const cClip = c as Clip & {
      id?: string;
      name?: string;
      track?: string;
      start?: number;
      duration?: number;
      effects?: Array<{ type?: string; name?: string }>;
    };
    const clipLabel = String(cClip.id || cClip.name || cClip.track || idx).replace(/"/g, "'");
    nodes.push({
      id: cId,
      label: `${(cClip.type || "clip").toUpperCase()}: ${clipLabel}`,
      type: nodeKindForClip(c),
    });

    const start = Number(cClip.start ?? 0);
    const dur = Number(cClip.duration ?? 5);
    const timeLabel = `[${start}s - ${start + dur}s]`;
    const targetId = parentId ?? "out_muxer";

    const showEffects = depth < effectiveDepth && effectiveDepth >= 2;
    if (showEffects && cClip.effects && cClip.effects.length > 0) {
      let prevId = cId;
      cClip.effects.forEach((eff, eIdx) => {
        const effId = `${cId}_fx_${eIdx}`;
        const effLabel = String(eff.type ?? eff.name ?? "effect").replace(/"/g, "'");
        nodes.push({ id: effId, label: `FX: ${effLabel}`, type: "shader" });
        edges.push({ from: prevId, to: effId, label: "RGBA" });
        prevId = effId;
      });
      edges.push({ from: prevId, to: targetId, label: timeLabel });
    } else {
      edges.push({ from: cId, to: targetId, label: timeLabel });
    }
  });

  if (format === "dot") {
    const lines = [
      "digraph CompositionGraph {",
      '  rankdir="LR";',
      '  node [shape="box", style="rounded,filled", fontname="Helvetica"];',
    ];
    for (const n of nodes) {
      lines.push(`  "${n.id}" [label="${n.label}", fillcolor="${dotFillForKind(n.type)}"];`);
    }
    for (const e of edges) {
      lines.push(`  "${e.from}" -> "${e.to}" [label="${e.label}"];`);
    }
    lines.push("}");
    return lines.join("\n");
  }

  if (format === "mermaid") {
    const lines = ["graph LR"];
    for (const n of nodes) lines.push(`  ${n.id}["${n.label}"]`);
    for (const e of edges) lines.push(`  ${e.from} -->|"${e.label}"| ${e.to}`);
    return lines.join("\n");
  }

  const lines = [`Composition Dependency Tree: ${composition.name || "Default"}`];
  for (const n of nodes) {
    if (n.id === "out_muxer") continue;
    lines.push(`├── [${n.type.toUpperCase()}] ${n.label}`);
    for (const e of edges.filter((edge) => edge.from === n.id)) {
      lines.push(`│   └── feeds into ${e.to} ${e.label}`);
    }
  }
  lines.push("└── [OUTPUT] Final Muxer / Output");
  return lines.join("\n");
}
