// Pairs JSON frame metadata with its binary payload by request/server sequence, FIFO and capped
export function createFrameTransport({ sendWs, nextSeq, limit = 24 }) {
  const pending = new Map();

  function request(frame, opts = {}) {
    const seq = nextSeq();
    sendWs({
      type: "frame/request",
      frame,
      requestSeq: seq,
      ...(typeof opts.scale === "number" ? { scale: opts.scale } : {}),
      ...(opts.pass ? { pass: opts.pass } : {}),
      ...(typeof opts.interactive === "boolean" ? { interactive: opts.interactive } : {}),
    });
    return seq;
  }

  function remember(msg) {
    const key = typeof msg.requestSeq === "number" ? msg.requestSeq : msg.serverSeq;
    if (typeof key !== "number") return;
    pending.delete(key);
    pending.set(key, msg);
    while (pending.size > limit) {
      const oldest = pending.keys().next().value;
      if (oldest === undefined) break;
      pending.delete(oldest);
    }
  }

  function take(lo) {
    if (pending.size === 0) return null;
    for (const [key, msg] of pending) {
      if ((key & 0xffff) === lo) {
        pending.delete(key);
        return msg;
      }
    }
    const fallbackKey = pending.keys().next().value;
    if (fallbackKey === undefined) return null;
    const fallback = pending.get(fallbackKey) ?? null;
    pending.delete(fallbackKey);
    return fallback;
  }

  function clear() {
    pending.clear();
  }

  return { request, remember, take, clear };
}
