import type { Alignment, LayoutItem, LayoutOptions, LayoutResult, Point, Size } from "./engine.js";

export type JustifyMode = "start" | "center" | "end" | "space-between" | "space-around";
export type SizingMode = "fixed" | "fill" | "hug";

export interface ContainerLayoutItem extends LayoutItem {
  readonly widthMode?: SizingMode;
  readonly heightMode?: SizingMode;
}

export interface FlexLayoutOptions extends LayoutOptions {
  readonly justify?: JustifyMode;
  readonly wrap?: boolean;
}

export interface GridLayoutOptions {
  readonly columns: number;
  readonly gap?: number;
  readonly rowGap?: number;
  readonly columnGap?: number;
  readonly padding?: { top: number; right: number; bottom: number; left: number };
  readonly containerSize: Size;
  readonly safeArea?: { top: number; right: number; bottom: number; left: number };
  readonly alignment?: Alignment;
}

export interface ExtendedLayoutResult extends LayoutResult {
  readonly sizes: Map<string, Size>;
}

const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

export function titleSafeArea(size: Size, ratio = 0.05): { top: number; right: number; bottom: number; left: number } {
  const x = Math.round(size.width * ratio);
  const y = Math.round(size.height * ratio);
  return { top: y, right: x, bottom: y, left: x };
}

function justifyOffsets(justify: JustifyMode, freeSpace: number, count: number): { lead: number; between: number } {
  const space = Math.max(0, freeSpace);
  if (count <= 0) return { lead: 0, between: 0 };
  switch (justify) {
    case "center":
      return { lead: space / 2, between: 0 };
    case "end":
      return { lead: space, between: 0 };
    case "space-between":
      return { lead: 0, between: count > 1 ? space / (count - 1) : 0 };
    case "space-around": {
      const unit = space / count;
      return { lead: unit / 2, between: unit };
    }
    case "start":
    default:
      return { lead: 0, between: 0 };
  }
}

export function layoutFlex(items: readonly ContainerLayoutItem[], options: FlexLayoutOptions): ExtendedLayoutResult {
  const isRow = options.direction === "row";
  const pad = options.padding;
  const safe = options.safeArea ?? ZERO_INSETS;
  const innerW = Math.max(0, options.containerSize.width - pad.left - pad.right - safe.left - safe.right);
  const innerH = Math.max(0, options.containerSize.height - pad.top - pad.bottom - safe.top - safe.bottom);
  const originX = pad.left + safe.left;
  const originY = pad.top + safe.top;
  const innerMain = isRow ? innerW : innerH;
  const innerCross = isRow ? innerH : innerW;
  const justify = options.justify ?? "start";
  const gap = options.gap;

  const positions = new Map<string, Point>();
  const sizes = new Map<string, Size>();
  if (items.length === 0) return { positions, sizes, contentSize: { width: pad.left + pad.right, height: pad.top + pad.bottom } };

  const lines: ContainerLayoutItem[][] = [];
  if (options.wrap) {
    let currentLine: ContainerLayoutItem[] = [];
    let usedMain = 0;
    for (const item of items) {
      const itemMain = isRow ? item.size.width : item.size.height;
      const nextUsed = currentLine.length === 0 ? itemMain : usedMain + gap + itemMain;
      if (currentLine.length > 0 && nextUsed > innerMain) {
        lines.push(currentLine);
        currentLine = [item];
        usedMain = itemMain;
      } else {
        currentLine.push(item);
        usedMain = nextUsed;
      }
    }
    if (currentLine.length > 0) lines.push(currentLine);
  } else {
    lines.push([...items]);
  }

  let crossCursor = 0;
  let maxUsedMain = 0;

  for (const line of lines) {
    let fixedMain = 0;
    let totalFlex = 0;
    let lineCross = 0;
    for (const item of line) {
      const m = item.margin ?? ZERO_INSETS;
      const mainSize = (isRow ? item.size.width : item.size.height) + (isRow ? m.left + m.right : m.top + m.bottom);
      const crossSize = (isRow ? item.size.height : item.size.width) + (isRow ? m.top + m.bottom : m.left + m.right);
      const isFillMain = (isRow ? item.widthMode : item.heightMode) === "fill";
      const flexWeight = item.flex && item.flex > 0 ? item.flex : isFillMain ? 1 : 0;
      if (flexWeight > 0) totalFlex += flexWeight;
      else fixedMain += mainSize;
      lineCross = Math.max(lineCross, crossSize);
    }
    if (!options.wrap && lines.length === 1) {
      lineCross = innerCross;
    }

    const totalGaps = gap * Math.max(0, line.length - 1);
    const freeSpace = Math.max(0, innerMain - fixedMain - totalGaps);
    const flexUnit = totalFlex > 0 ? freeSpace / totalFlex : 0;
    const leftover = totalFlex > 0 ? 0 : freeSpace;
    const { lead, between } = justifyOffsets(justify, leftover, line.length);

    let mainCursor = lead;
    for (const item of line) {
      const m = item.margin ?? ZERO_INSETS;
      const isFillMain = (isRow ? item.widthMode : item.heightMode) === "fill";
      const isFillCross = (isRow ? item.heightMode : item.widthMode) === "fill";
      const flexWeight = item.flex && item.flex > 0 ? item.flex : isFillMain ? 1 : 0;

      const resolvedMain = flexWeight > 0
        ? Math.max(0, flexWeight * flexUnit - (isRow ? m.left + m.right : m.top + m.bottom))
        : (isRow ? item.size.width : item.size.height);
      const resolvedCross = (options.alignment === "stretch" || isFillCross)
        ? Math.max(0, lineCross - (isRow ? m.top + m.bottom : m.left + m.right))
        : (isRow ? item.size.height : item.size.width);

      let crossOffset = 0;
      if (options.alignment === "center") crossOffset = (lineCross - resolvedCross - (isRow ? m.top + m.bottom : m.left + m.right)) / 2;
      else if (options.alignment === "end") crossOffset = lineCross - resolvedCross - (isRow ? m.top + m.bottom : m.left + m.right);

      const x = isRow ? originX + mainCursor + m.left : originX + crossCursor + crossOffset + m.left;
      const y = isRow ? originY + crossCursor + crossOffset + m.top : originY + mainCursor + m.top;
      const w = isRow ? resolvedMain : resolvedCross;
      const h = isRow ? resolvedCross : resolvedMain;

      positions.set(item.id, { x, y });
      sizes.set(item.id, { width: w, height: h });
      mainCursor += resolvedMain + (isRow ? m.left + m.right : m.top + m.bottom) + gap + between;
    }
    maxUsedMain = Math.max(maxUsedMain, mainCursor - gap - between);
    crossCursor += lineCross + gap;
  }

  const totalCross = Math.max(0, crossCursor - gap);
  return {
    positions,
    sizes,
    contentSize: {
      width: (isRow ? maxUsedMain : totalCross) + pad.left + pad.right,
      height: (isRow ? totalCross : maxUsedMain) + pad.top + pad.bottom,
    },
  };
}

export function layoutGrid(items: readonly ContainerLayoutItem[], options: GridLayoutOptions): ExtendedLayoutResult {
  const cols = Math.max(1, Math.floor(options.columns));
  const pad = options.padding ?? ZERO_INSETS;
  const safe = options.safeArea ?? ZERO_INSETS;
  const colGap = options.columnGap ?? options.gap ?? 0;
  const rowGap = options.rowGap ?? options.gap ?? 0;
  const innerW = Math.max(0, options.containerSize.width - pad.left - pad.right - safe.left - safe.right);
  const originX = pad.left + safe.left;
  const originY = pad.top + safe.top;
  const cellW = Math.max(0, (innerW - colGap * (cols - 1)) / cols);

  const positions = new Map<string, Point>();
  const sizes = new Map<string, Size>();
  const rowCount = Math.ceil(items.length / cols);
  let yCursor = originY;

  for (let row = 0; row < rowCount; row += 1) {
    let rowHeight = 0;
    for (let col = 0; col < cols; col += 1) {
      const item = items[row * cols + col];
      if (!item) continue;
      rowHeight = Math.max(rowHeight, item.size.height);
    }
    for (let col = 0; col < cols; col += 1) {
      const item = items[row * cols + col];
      if (!item) continue;
      const w = item.widthMode === "fill" || options.alignment === "stretch" ? cellW : Math.min(cellW, item.size.width);
      const h = item.heightMode === "fill" || options.alignment === "stretch" ? rowHeight : item.size.height;
      let x = originX + col * (cellW + colGap);
      let y = yCursor;
      if (options.alignment === "center") {
        x += (cellW - w) / 2;
        y += (rowHeight - h) / 2;
      } else if (options.alignment === "end") {
        x += cellW - w;
        y += rowHeight - h;
      }
      positions.set(item.id, { x, y });
      sizes.set(item.id, { width: w, height: h });
    }
    yCursor += rowHeight + rowGap;
  }

  return {
    positions,
    sizes,
    contentSize: {
      width: innerW + pad.left + pad.right,
      height: Math.max(0, yCursor - rowGap - originY) + pad.top + pad.bottom,
    },
  };
}
