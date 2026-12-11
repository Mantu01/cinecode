function normalizeHostname(hostname: string): string {
  const lower = hostname.toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) return lower.slice(1, -1);
  return lower;
}

export function isLoopbackHostname(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  return clean === "127.0.0.1" || clean === "localhost" || clean === "::1";
}

export interface HostValidationOptions {
  readonly boundHost?: string;
  readonly boundPort?: number;
  readonly allowNetwork?: boolean;
}

function parseAuthority(rawAuthority: string): { hostname: string; port: string } | null {
  const trimmed = rawAuthority.trim();
  if (!trimmed || trimmed.includes("@") || trimmed.includes("/") || trimmed.includes("\\") || /\s/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(`http://${trimmed}`);
    if (parsed.username || parsed.password) return null;
    const hostname = normalizeHostname(parsed.hostname);
    if (!hostname) return null;
    const port = parsed.port || "";
    return { hostname, port };
  } catch {
    return null;
  }
}

/** Validates HTTP/WS `Host` header against bound host/port and loopback rules. */
export function isValidServerHostHeader(
  hostHeader: string | undefined,
  opts: HostValidationOptions = {},
): boolean {
  if (!hostHeader) return false;
  const auth = parseAuthority(hostHeader);
  if (!auth) return false;
  const allowNetwork = opts.allowNetwork === true;
  if (!allowNetwork && !isLoopbackHostname(auth.hostname)) return false;

  if (typeof opts.boundPort === "number" && opts.boundPort > 0 && auth.port) {
    if (Number(auth.port) !== opts.boundPort) return false;
  }
  if (opts.boundHost && opts.boundHost !== "0.0.0.0" && opts.boundHost !== "::") {
    const boundNorm = normalizeHostname(opts.boundHost);
    if (isLoopbackHostname(boundNorm)) {
      if (!isLoopbackHostname(auth.hostname)) return false;
    } else if (auth.hostname !== boundNorm && (!allowNetwork || !isLoopbackHostname(auth.hostname))) {
      return false;
    }
  }
  return true;
}

/** Strictly checks `Origin` against bound protocol/host/port to block CSWH attacks. */
export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  opts: HostValidationOptions = {},
): boolean {
  if (!originHeader) return true;
  if (originHeader === "null") return false;
  if (originHeader.includes("@")) return false;

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }

  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
  if (originUrl.username || originUrl.password) return false;

  const originHost = normalizeHostname(originUrl.hostname);
  if (!opts.allowNetwork && !isLoopbackHostname(originHost)) return false;

  const originPort = originUrl.port || (originUrl.protocol === "https:" ? "443" : "80");
  if (!hostHeader) {
    if (typeof opts.boundPort === "number" && opts.boundPort > 0) {
      return Number(originPort) === opts.boundPort;
    }
    return false;
  }

  const parsedHost = parseAuthority(hostHeader);
  if (!parsedHost) return false;

  if (isLoopbackHostname(originHost) && isLoopbackHostname(parsedHost.hostname)) {
    const expectedPort = parsedHost.port || (typeof opts.boundPort === "number" && opts.boundPort > 0 ? String(opts.boundPort) : "80");
    return originPort === expectedPort;
  }

  const expectedPort = parsedHost.port || (typeof opts.boundPort === "number" && opts.boundPort > 0 ? String(opts.boundPort) : "80");
  return originHost === parsedHost.hostname && originPort === expectedPort;
}
