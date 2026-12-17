import { parseUnit, resolveSizePreset, type UnitContext } from "../core/units.js";
import {
  anchorPosition,
  layoutFlex,
  layoutGrid,
  layoutStack,
  titleSafeArea,
  type ContainerLayoutItem,
  type Size,
} from "../renderer/layout/engine.js";
import { measureTextWidth } from "../renderer/text/utils.js";
import type { AirContainerChild, AirContainerNode, AirDocument, AirLeafNode, AirNode } from "./schema.js";

export interface ContentMeasurer {
  readonly measureText: (text: string, style: { readonly fontSize?: number; readonly fontFamily?: string }, maxWidth?: number) => Size;
  readonly mediaSize?: (src: string) => Size | null;
}

export const defaultContentMeasurer: ContentMeasurer = {
  measureText: (text, style, maxWidth) => {
    const fontSize = style.fontSize ?? 48;
    const rawW = measureTextWidth(text, {
      fontSize,
      fontFamily: style.fontFamily ?? "sans-serif",
    });
    const width = maxWidth !== undefined ? Math.min(Math.ceil(rawW), maxWidth) : Math.ceil(rawW);
    const lines = maxWidth && rawW > maxWidth ? Math.ceil(rawW / maxWidth) : 1;
    return { width: Math.max(1, width), height: Math.ceil(fontSize * 1.2 * lines) };
  },
};

function resolveNodeUnits(node: AirNode, ctx: UnitContext): AirNode {
  if (node.type === "transition") return node;
  const fontSize = "fontSize" in node && typeof node.fontSize === "number" ? node.fontSize : ctx.fontSize;
  const nodeCtx: UnitContext = { ...ctx, fontSize };
  const resolvedPos = node.position
    ? {
        x: parseUnit(node.position.x, { ...nodeCtx, axis: "x" }),
        y: parseUnit(node.position.y, { ...nodeCtx, axis: "y" }),
      }
    : undefined;
  const resolvedMargin = node.margin !== undefined ? parseUnit(node.margin, { ...nodeCtx, axis: "x" }) : undefined;
  const width = "width" in node && node.width !== undefined ? parseUnit(node.width, { ...nodeCtx, axis: "x" }) : undefined;
  const height = "height" in node && node.height !== undefined ? parseUnit(node.height, { ...nodeCtx, axis: "y" }) : undefined;

  const base = {
    ...node,
    ...(resolvedPos ? { position: resolvedPos } : {}),
    ...(resolvedMargin !== undefined ? { margin: resolvedMargin } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };

  if ("children" in base) {
    const containerW = typeof width === "number" ? width : ctx.containerWidth;
    const containerH = typeof height === "number" ? height : ctx.containerHeight;
    const gap = base.gap !== undefined ? parseUnit(base.gap, { ...nodeCtx, axis: "x" }) : undefined;
    const padding = base.padding !== undefined ? parseUnit(base.padding, { ...nodeCtx, axis: "x" }) : undefined;
    const childCtx: UnitContext = {
      ...nodeCtx,
      containerWidth: containerW,
      containerHeight: containerH,
    };
    return {
      ...base,
      ...(gap !== undefined ? { gap } : {}),
      ...(padding !== undefined ? { padding } : {}),
      children: base.children.map((c) => resolveNodeUnits(c, childCtx) as AirContainerChild),
    };
  }
  return base as AirNode;
}

export function resolveUnitsPass(air: AirDocument): AirDocument {
  const size = resolveSizePreset(air.size, { requireEven: true });
  const ctx: UnitContext = {
    containerWidth: size.width,
    containerHeight: size.height,
    viewportWidth: size.width,
    viewportHeight: size.height,
  };
  return {
    ...air,
    size,
    tracks: air.tracks.map((tr) => ({
      ...tr,
      clips: tr.clips.map((c) => resolveNodeUnits(c, ctx)),
    })),
  };
}

function measureNodeSize(node: AirLeafNode | AirContainerNode, containerSize: Size, measurer: ContentMeasurer): Size {
  if ("width" in node && typeof node.width === "number" && "height" in node && typeof node.height === "number") {
    return { width: node.width, height: node.height };
  }
  if ("children" in node) {
    let maxW = 0;
    let maxH = 0;
    for (const child of node.children) {
      if (child.type === "transition") continue;
      const sz = measureNodeSize(child, containerSize, measurer);
      const px = typeof child.position?.x === "number" ? child.position.x : 0;
      const py = typeof child.position?.y === "number" ? child.position.y : 0;
      maxW = Math.max(maxW, px + sz.width);
      maxH = Math.max(maxH, py + sz.height);
    }
    return { width: Math.max(1, maxW), height: Math.max(1, maxH) };
  }
  if (node.type === "text") {
    return measurer.measureText(node.text, { fontSize: node.fontSize, fontFamily: node.fontFamily }, node.maxWidth);
  }
  if ((node.type === "image" || node.type === "video") && measurer.mediaSize) {
    const probed = measurer.mediaSize(node.src);
    if (probed) return probed;
  }
  if (node.type === "solid") return containerSize;
  return {
    width: "width" in node && typeof node.width === "number" ? node.width : 100,
    height: "height" in node && typeof node.height === "number" ? node.height : 100,
  };
}

function resolveContainerLayout(
  node: AirContainerNode,
  containerSize: Size,
  safeArea: { top: number; right: number; bottom: number; left: number } | undefined,
  measurer: ContentMeasurer,
): AirContainerNode {
  const cW = typeof node.width === "number" ? node.width : containerSize.width;
  const cH = typeof node.height === "number" ? node.height : containerSize.height;
  const box: Size = { width: cW, height: cH };
  const padVal = typeof node.padding === "number" ? node.padding : 0;
  const padding = { top: padVal, right: padVal, bottom: padVal, left: padVal };
  const gap = typeof node.gap === "number" ? node.gap : 0;
  const alignment = node.alignment ?? "start";

  const items: ContainerLayoutItem[] = node.children.map((child, idx) => {
    if (child.type === "transition") {
      return { id: `transition-${idx}`, size: { width: 0, height: 0 }, margin: { top: 0, right: 0, bottom: 0, left: 0 } };
    }
    const m = typeof child.margin === "number" ? child.margin : 0;
    return {
      id: child.id ?? `child-${idx}`,
      size: measureNodeSize(child, box, measurer),
      margin: { top: m, right: m, bottom: m, left: m },
      flex: child.flex,
    };
  });

  let positions: Map<string, { x: number; y: number }>;
  let sizes: Map<string, Size> | undefined;
  if (node.type === "grid") {
    const res = layoutGrid(items, { columns: node.columns ?? 2, gap, padding, containerSize: box, safeArea, alignment });
    positions = res.positions;
    sizes = res.sizes;
  } else if (node.type === "row" || node.type === "column") {
    const res = layoutFlex(items, {
      direction: node.type,
      gap,
      alignment,
      padding,
      containerSize: box,
      safeArea,
      justify: node.justify,
      wrap: node.wrap,
    });
    positions = res.positions;
    sizes = res.sizes;
  } else if (node.type === "stack") {
    const res = layoutStack(items, { direction: "row", gap, alignment, padding, containerSize: box, safeArea });
    positions = res.positions;
  } else {
    return node;
  }

  const children = node.children.map((child, idx) => {
    if (child.type === "transition") return child;
    const id = child.id ?? `child-${idx}`;
    const pos = positions.get(id);
    const sz = sizes?.get(id);
    if (!pos) return child;
    return {
      ...child,
      position: { x: pos.x, y: pos.y },
      ...(sz && child.type !== "text" && child.type !== "audio" && child.type !== "subtitle"
        ? { width: sz.width, height: sz.height }
        : {}),
    };
  });

  return { ...node, type: "group", children };
}

export function resolveLayoutPass(air: AirDocument, measurer: ContentMeasurer = defaultContentMeasurer): AirDocument {
  const compSize = resolveSizePreset(air.size, { requireEven: true });
  const safeArea = air.safeArea ? titleSafeArea(compSize) : undefined;

  const resolveNode = (node: AirNode, depth = 0): AirNode => {
    if (node.type === "transition" || depth > 32) return node;
    if ("children" in node) {
      const resolvedChildren = node.children.map((c) => resolveNode(c, depth + 1) as AirContainerChild);
      const updatedNode = { ...node, children: resolvedChildren };
      if (updatedNode.type === "stack" || updatedNode.type === "row" || updatedNode.type === "column" || updatedNode.type === "grid") {
        return resolveContainerLayout(updatedNode, compSize, safeArea, measurer);
      }
      return updatedNode;
    }
    if (node.anchor && !node.position) {
      const sz = measureNodeSize(node, compSize, measurer);
      const m = typeof node.margin === "number" ? node.margin : 0;
      const safe = safeArea ?? { top: 0, right: 0, bottom: 0, left: 0 };
      const pos = anchorPosition(compSize, sz, node.anchor, {
        top: m + safe.top,
        right: m + safe.right,
        bottom: m + safe.bottom,
        left: m + safe.left,
      });
      return { ...node, position: pos };
    }
    return node;
  };

  return {
    ...air,
    size: compSize,
    tracks: air.tracks.map((tr) => ({ ...tr, clips: tr.clips.map(resolveNode) })),
  };
}
