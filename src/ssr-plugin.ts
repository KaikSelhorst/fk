// Registers the fk plugin for the server (`ssr: true`) in a Bun process:
// bunfig.toml `preload = ["fk/ssr-plugin"]`, then `bun server.tsx`.
import { fk } from "./plugin";

Bun.plugin(fk({ ssr: true }));
