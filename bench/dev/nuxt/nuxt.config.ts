// WebSockets (Nitro's, experimental) only when bench/meta/ws.ts builds it: the other benchmarks' Nuxt stays as it was.
export default defineNuxtConfig({
  devtools: { enabled: false },
  telemetry: false,
  compatibilityDate: "2026-01-01",
  ...(process.env.BENCH_WS === "1" ? { nitro: { experimental: { websocket: true } } } : {}),
});
