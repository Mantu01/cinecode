import { getGlobalCacheService, GlobalCacheService, type GlobalCacheStats } from "../pipeline/global-cache.js";

function computeCategoryLimits(totalBytes: number): Record<string, number> {
  const limits: Record<string, number> = {};
  for (const [cat, ratio] of Object.entries(CATEGORY_QUOTA_RATIOS)) {
    limits[cat] = Math.max(1024, Math.floor(totalBytes * ratio));
  }
  return limits;
}

export type CacheCategory = "images" | "video-frames" | "rgba" | "canvases" | "3d" | "general";

export const CATEGORY_QUOTA_RATIOS: Record<CacheCategory, number> = {
  "video-frames": 0.30,
  "canvases": 0.25,
  "images": 0.20,
  "rgba": 0.10,
  "3d": 0.10,
  "general": 0.05,
};

export interface SessionEntryRecord {
  readonly category: string;
  readonly key: string;
  readonly cleanup?: () => void;
}

export class ProcessCacheRegistry {
  private readonly globalService: GlobalCacheService;
  private readonly sessionEntries = new Map<string, SessionEntryRecord[]>();

  constructor(totalBudgetBytes = 256 * 1024 * 1024, sharedService?: GlobalCacheService) {
    const limits = computeCategoryLimits(totalBudgetBytes);
    if (sharedService) {
      sharedService.reconfigureBudget(totalBudgetBytes, limits);
      this.globalService = sharedService;
    } else {
      this.globalService = new GlobalCacheService(totalBudgetBytes, limits);
    }
  }

  configureBudget(totalBudgetBytes: number): void {
    if (totalBudgetBytes <= 0) return;
    if (this.globalService.maxBytes === totalBudgetBytes) return;
    // Note: keep existing GlobalCacheService while active render jobs hold live entries
    if (this.sessionEntries.size > 0 || this.globalService.size > 0) return;
    this.globalService.reconfigureBudget(totalBudgetBytes, computeCategoryLimits(totalBudgetBytes));
  }

  getService(): GlobalCacheService {
    return this.globalService;
  }

  registerSessionEntry(sessionId: string, category: string, key: string, cleanup?: () => void): void {
    let list = this.sessionEntries.get(sessionId);
    if (!list) {
      list = [];
      this.sessionEntries.set(sessionId, list);
    }
    list.push({ category, key, cleanup });
  }

  releaseSession(sessionId: string): void {
    const list = this.sessionEntries.get(sessionId);
    if (!list) return;
    this.sessionEntries.delete(sessionId);
    for (const entry of list) {
      try {
        entry.cleanup?.();
      // Note: handled: best-effort operation; failure is non-fatal
      } catch {
        // Note: best-effort cleanup on release
      }
      this.globalService.delete(entry.category, entry.key);
    }
  }

  clearAll(): void {
    for (const list of this.sessionEntries.values()) {
      for (const entry of list) {
        try {
          entry.cleanup?.();
        // Note: handled: best-effort operation; failure is non-fatal
        } catch {
          // Note: best-effort cleanup
        }
      }
    }
    this.sessionEntries.clear();
    this.globalService.clear();
  }

  getStats(): GlobalCacheStats {
    return this.globalService.stats();
  }
}

let defaultRegistry: ProcessCacheRegistry | null = null;

export function getProcessCacheRegistry(totalBudget?: number): ProcessCacheRegistry {
  if (!defaultRegistry) {
    defaultRegistry = new ProcessCacheRegistry(totalBudget, getGlobalCacheService(totalBudget));
  } else if (totalBudget !== undefined && defaultRegistry.getStats().maxBytes !== totalBudget) {
    defaultRegistry.configureBudget(totalBudget);
  }
  return defaultRegistry;
}

export function configureProcessCacheRegistry(budgetBytes: number): void {
  getProcessCacheRegistry(budgetBytes).configureBudget(budgetBytes);
}

export function releaseSessionCaches(sessionId: string): void {
  defaultRegistry?.releaseSession(sessionId);
}
