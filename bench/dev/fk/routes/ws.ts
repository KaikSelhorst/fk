// The WebSocket of bench/meta/ws.ts: every connection on the topic "bench";
// "pub …" is published to it (the others get it), anything else echoed back.
import type { Socket } from "fk/routes";

export const socket: Socket<"/ws"> = {
  open(ws) {
    ws.subscribe("bench");
  },
  message(ws, message) {
    const text = String(message);
    if (text.startsWith("pub")) ws.publish("bench", text);
    else ws.send(text);
  },
};
