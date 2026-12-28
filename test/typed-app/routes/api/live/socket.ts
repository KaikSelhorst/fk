import type { Socket } from "fk/routes";
export const socket: Socket<"/api/live/socket"> = { open: (ws) => ws.subscribe("all") };
