import { server as fn } from "fk/routes";
export const bump = fn(async (n: number) => n + 1);
export const reset: () => Promise<number> = fn(async () => 0);
export const named = fn<[string], string>(async (s) => s);
