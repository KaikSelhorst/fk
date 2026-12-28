import type { Socket } from "fk/routes";
export const socket: Socket<"/api/rooms/[room]/socket"> = { open: (ws) => ws.subscribe("chat") };
