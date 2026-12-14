import type { DrawMode, DrawPlanReason, PlannedClip, RenderPlanCounts } from "./render-plan.js";
import type { RenderContext } from "./engine-types.js";

let planDirect = 0;
let planLayer = 0;
const planReasons: Record<string, number> = {};

export function resetRenderPlanCounts(): void {
  planDirect = 0;
  planLayer = 0;
  for (const key of Object.keys(planReasons)) delete planReasons[key];
}

export function recordRenderPlanClip(mode: DrawMode, reason: DrawPlanReason): void {
  if (mode === "direct") planDirect += 1;
  else planLayer += 1;
  planReasons[reason] = (planReasons[reason] ?? 0) + 1;
}

export function getRenderPlanCounts(): RenderPlanCounts {
  return { direct: planDirect, layer: planLayer, reasons: { ...planReasons } };
}

export function shouldExplainPlan(context: RenderContext): boolean {
  return context.explainPlan === true || process.env.CINECODE_EXPLAIN_PLAN === "1";
}

export function emitExplainPlan(frame: number, planned: readonly PlannedClip[]): void {
  let direct = 0;
  let layer = 0;
  const reasons: Record<string, number> = {};
  for (const item of planned) {
    if (item.mode === "direct") direct += 1;
    else {
      layer += 1;
      reasons[item.reason] = (reasons[item.reason] ?? 0) + 1;
    }
  }
  const detail = Object.entries(reasons)
    .map(([reason, count]) => `${reason}=${count}`)
    .join(", ");
  process.stderr.write(
    `[render-plan] frame=${frame} direct=${direct} layer=${layer}${detail ? ` (${detail})` : ""}\n`,
  );
}
