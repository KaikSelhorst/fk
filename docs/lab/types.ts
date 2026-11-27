// The Lab: the features under study and their implementation options, to
// compare before one is chosen. Each option: how an app would write it,
// what it gives and costs, and a score per criterion (1–5, higher is better;
// estimates until built and measured). A study is a file of its own in this
// folder (<slug>.ts), listed in index.ts: that list is the order the Lab shows.

export type Criterion = "dx" | "performance" | "size" | "effort" | "familiar";

export interface CriterionInfo {
  key: string;
  label: string;
  hint: string;
}

export const CRITERIA: (CriterionInfo & { key: Criterion })[] = [
  { key: "dx", label: "DX", hint: "how little an app writes and has to know" },
  { key: "performance", label: "Performance", hint: "speed at runtime, server and browser" },
  { key: "size", label: "Size", hint: "what an app carries (higher: smaller)" },
  { key: "effort", label: "Effort", hint: "how much there is to build (higher: less)" },
  { key: "familiar", label: "Familiar", hint: "how close to what developers know" },
];

export interface Option {
  id: string;
  name: string;
  summary: string;
  code: string;
  pros: string[];
  cons: string[];
  /** what it costs, as estimated or measured */
  cost: string;
  /** every criterion's score, the feature's own included */
  scores: Record<Criterion, number> & Record<string, number>;
  recommended?: boolean;
}

/** How a framework does it today. */
export interface Prior {
  name: string;
  code: string;
  /** what its users complain about most (issues, discussions) */
  complaints: string[];
}

export interface Feature {
  slug: string;
  title: string;
  question: string;
  status: "studying" | "decided" | "built";
  /** the option chosen, once decided */
  chosen?: string;
  /** criteria that only matter for this feature, after the common ones */
  criteria?: CriterionInfo[];
  /** what holds whichever option is chosen */
  notes?: string[];
  /** how other frameworks do it today, and what their users complain about */
  frameworks?: Prior[];
  options: Option[];
}
