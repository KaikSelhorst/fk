// The Lab: one file a study (each <slug>.ts), listed here in the order the Lab shows them. A study
// done (built, or decided and built) leaves the Lab: its decision is in the code, GUIDELINES.md and git.
import { study as check } from "./check";
import { study as testing } from "./testing";

export * from "./types";
import type { Feature } from "./types";

export const FEATURES: Feature[] = [check, testing];
