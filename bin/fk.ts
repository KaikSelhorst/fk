#!/usr/bin/env bun
// fk CLI — uses only Bun.serve and Bun.build (no Vite, Babel, esbuild...).
// Each command is in src/cli/.
import { command } from "../src/cli/args";
import { build } from "../src/cli/build";
import { check } from "../src/cli/check";
import { dev } from "../src/cli/dev";

if (command === "check") await check();
else if (command === "dev") await dev();
else if (command === "build") await build();
