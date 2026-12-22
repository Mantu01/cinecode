const READ_ONLY_WS = new Set([
  "hello", "ping", "status:request", "select", "view:set", "view:reset",
  "camera:orbit", "camera:zoom", "camera:pan", "camera:preset", "camera:reset",
  "play", "pause", "seek", "fps", "loop", "layer:visibility", "layer:solo", "layer:mute",
  "effects", "effects:mode", "seed", "audio:bus", "cadence:set", "onion:set",
  "preview:frame", "ir/get", "frame/request",
]);

// WebSocket transport with read-only allowlist and exponential reconnect backoff
export function createWsClient({ getReadOnly, onOpen, onState, onBinary, onJson }) {
  let socket = null;
  let retryTimer = null;
  let attempts = 0;

  function send(message) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    if (getReadOnly() && !READ_ONLY_WS.has(message.type)) return;
    socket.send(JSON.stringify(message));
  }

  function connect() {
    if (retryTimer) clearTimeout(retryTimer);
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.binaryType = "arraybuffer";
    socket = ws;
    ws.addEventListener("open", () => {
      attempts = 0;
      onState("connected");
      onOpen();
    });
    ws.addEventListener("close", () => {
      if (socket !== ws) return;
      socket = null;
      const delay = Math.min(20000, 400 * Math.pow(2, attempts));
      attempts += 1;
      onState(`reconnecting (${attempts})`);
      retryTimer = setTimeout(connect, delay);
    });
    ws.addEventListener("message", (ev) => {
      if (ev.data instanceof ArrayBuffer) { onBinary(ev.data); return; }
      try {
        onJson(JSON.parse(ev.data));
      } catch {
        // Note: handled: malformed JSON frame ignored safely
      }
    });
  }

  return { send, connect };
}
