// The WebSocket of bench/meta/ws.ts, Nitro's (crossws): every peer on the
// topic "bench"; "pub …" is published to it (the others get it), anything else echoed back.
export default defineWebSocketHandler({
  open(peer) {
    peer.subscribe("bench");
  },
  message(peer, message) {
    const text = message.text();
    if (text.startsWith("pub")) peer.publish("bench", text);
    else peer.send(text);
  },
});
