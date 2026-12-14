import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { writeFileAtomicSync } from "../shared/atomic-fs.js";

export type GpuBackendApi = "vulkan" | "metal" | "d3d12";

export interface GpuAdapterInfo {
  readonly api: GpuBackendApi;
  readonly name: string;
  readonly vendor?: string;
  readonly driver?: string;
  readonly available: boolean;
  readonly software?: boolean;
  readonly reason?: string;
}

export interface GpuProbeReport {
  readonly os: NodeJS.Platform;
  readonly driverIdentity: string;
  readonly cached: boolean;
  readonly durationMs: number;
  readonly supportedApis: readonly GpuBackendApi[];
  readonly adapters: readonly GpuAdapterInfo[];
}

const gpuReportMemoryCache = new Map<string, GpuProbeReport>();
let cachedDriverIdentity: { readonly driverIdentity: string; readonly gpuNames: readonly string[] } | null = null;

export function resetGpuProbeCache(): void {
  gpuReportMemoryCache.clear();
  cachedDriverIdentity = null;
}

function detectDriverIdentity(refresh = false): { readonly driverIdentity: string; readonly gpuNames: readonly string[] } {
  if (!refresh && cachedDriverIdentity) return cachedDriverIdentity;
  const platform = os.platform();
  let detected: { readonly driverIdentity: string; readonly gpuNames: readonly string[] } | null = null;
  try {
    if (platform === "win32") {
      const res = spawnSync(
        "powershell",
        ["-NoProfile", "-Command", "Get-CimInstance Win32_VideoController | ForEach-Object { \"$($_.Name)|$($_.DriverVersion)\" }"],
        { encoding: "utf8", timeout: 1500, windowsHide: true },
      );
      if (res.status === 0) {
        const lines = (res.stdout ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length > 0) {
          detected = {
            driverIdentity: `${platform}:${os.arch()}:${lines.join(";")}`,
            gpuNames: lines.map((l) => l.split("|")[0] ?? "GPU"),
          };
        }
      }
    } else if (platform === "darwin") {
      const res = spawnSync("system_profiler", ["SPDisplaysDataType", "-json"], { encoding: "utf8", timeout: 1500, windowsHide: true });
      if (res.status === 0 && res.stdout) {
        try {
          const parsed = JSON.parse(res.stdout) as { SPDisplaysDataType?: Array<{ sppci_model?: string; _name?: string }> };
          const names = (parsed.SPDisplaysDataType ?? [])
            .map((d) => d.sppci_model ?? d._name)
            .filter((n): n is string => typeof n === "string" && n.trim().length > 0);
          detected = { driverIdentity: `${platform}:${os.arch()}:${names.join(";") || os.release()}`, gpuNames: names.length > 0 ? names : ["Apple GPU"] };
        } catch {
          detected = { driverIdentity: `${platform}:${os.arch()}:${os.release()}`, gpuNames: ["Apple GPU"] };
        }
      }
    } else if (platform === "linux") {
      const res = spawnSync("vulkaninfo", ["--summary"], { encoding: "utf8", timeout: 1500, windowsHide: true });
      if (res.status === 0 && res.stdout) {
        const match = res.stdout.match(/deviceName\s*=\s*(.+)/);
        const name = match ? match[1]!.trim() : "Vulkan GPU";
        detected = { driverIdentity: `${platform}:${os.arch()}:${name}`, gpuNames: [name] };
      }
    }
  } catch { // Note: handled: probe must never throw on missing OS tools
  }
  cachedDriverIdentity = detected ?? { driverIdentity: `${platform}:${os.arch()}:${os.release()}`, gpuNames: [] };
  return cachedDriverIdentity;
}

async function probeWebGpuAdapter(api: GpuBackendApi): Promise<GpuAdapterInfo | null> {
  try {
    const modName = "webgpu";
    const mod = await import(modName) as { create?: (args?: string[]) => { requestAdapter: () => Promise<unknown> } };
    if (typeof mod?.create !== "function") return null;
    const gpu = mod.create();
    const adapter = await Promise.race([
      gpu.requestAdapter(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]) as { info?: { device?: string; vendor?: string; description?: string }; isFallbackAdapter?: boolean } | null;
    if (!adapter) return null;
    return {
      api,
      name: adapter.info?.device || adapter.info?.description || "WebGPU Adapter",
      vendor: adapter.info?.vendor,
      available: true,
      software: adapter.isFallbackAdapter === true,
    };
  } catch { // Note: handled: optional webgpu module unavailable
    return null;
  }
}

export async function probeGpuAdapters(options: {
  readonly cacheDir?: string;
  readonly refresh?: boolean;
} = {}): Promise<GpuProbeReport> {
  const started = Date.now(); // Note: nondeterminism-allowed: probe latency measurement only
  const platform = os.platform();
  const { driverIdentity, gpuNames } = detectDriverIdentity(options.refresh);
  const cachePath = options.cacheDir ? join(options.cacheDir, "gpu-probe.json") : null;
  const memKey = `${platform}:${driverIdentity}:${cachePath ?? "mem"}`;

  if (!options.refresh) {
    const memHit = gpuReportMemoryCache.get(memKey);
    if (memHit) return { ...memHit, cached: true };
  }

  if (cachePath && !options.refresh && existsSync(cachePath)) {
    try {
      const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as GpuProbeReport;
      if (parsed && parsed.driverIdentity === driverIdentity && Array.isArray(parsed.adapters)) {
        const cachedReport = { ...parsed, cached: true };
        gpuReportMemoryCache.set(memKey, cachedReport);
        return cachedReport;
      }
    } catch { // Note: handled: corrupt cache falls through to fresh probe
    }
  }

  const apis: GpuBackendApi[] =
    platform === "darwin" ? ["metal", "vulkan"] : platform === "win32" ? ["d3d12", "vulkan"] : ["vulkan"];

  const adapters: GpuAdapterInfo[] = [];
  for (const api of apis) {
    const webgpuInfo = await probeWebGpuAdapter(api);
    if (webgpuInfo) {
      adapters.push(webgpuInfo);
      continue;
    }
    if (api === "d3d12" && platform === "win32" && gpuNames.length > 0) {
      adapters.push({ api, name: gpuNames[0]!, available: true, driver: driverIdentity.split("|")[1] });
    } else if (api === "metal" && platform === "darwin" && gpuNames.length > 0) {
      adapters.push({ api, name: gpuNames[0]!, available: true });
    } else if (api === "vulkan" && platform === "linux") {
      let vulkanOk: boolean;
      try {
        const res = spawnSync("vulkaninfo", ["--summary"], { encoding: "utf8", timeout: 1000, windowsHide: true });
        vulkanOk = res.status === 0;
      } catch { // Note: handled: missing vulkaninfo reports vulkan unavailable
        vulkanOk = false;
      }
      adapters.push({
        api,
        name: gpuNames[0] ?? "Vulkan",
        available: vulkanOk,
        ...(vulkanOk ? {} : { reason: "vulkaninfo/webgpu not available" }),
      });
    } else {
      adapters.push({ api, name: api, available: false, reason: "adapter unavailable or probe timed out" });
    }
  }

  const report: GpuProbeReport = {
    os: platform,
    driverIdentity,
    cached: false,
    durationMs: Date.now() - started, // Note: nondeterminism-allowed: probe latency measurement only
    supportedApis: adapters.filter((a) => a.available && !a.software).map((a) => a.api),
    adapters,
  };

  gpuReportMemoryCache.set(memKey, report);
  if (cachePath) {
    try {
      writeFileAtomicSync(cachePath, JSON.stringify(report, null, 2));
    } catch { // Note: handled: read-only cacheDir does not fail probe
    }
  }

  return report;
}
