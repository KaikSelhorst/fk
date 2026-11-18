import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";
// remote functions (bench/meta/fn.ts) are still experimental in SvelteKit
export default defineConfig({ plugins: [sveltekit({ adapter: adapter(), experimental: { remoteFunctions: true } })] });
