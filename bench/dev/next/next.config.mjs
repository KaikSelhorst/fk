// The browser of bench/dev/hmr.ts opens the page at this machine's address
// (WSL: the browser runs on Windows): Next.js serves its dev resources and
// hot updates only to the origins allowed here.
import { networkInterfaces } from "node:os";

export default {
  allowedDevOrigins: Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4")
    .map((i) => i.address),
};
