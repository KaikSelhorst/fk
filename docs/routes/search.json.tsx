// /search.json: the docs' search index, every guide's sections with their text, written once by the
// build (prerender()). The search box (pages/search.tsx) fetches it when it first opens.
import { prerender } from "fk/routes";
import { GUIDES } from "../guides";
import { guideHtml } from "../guide-pages";
import { slug } from "../slug";

/** A section of a guide: its heading (none for the text before the first), its id, its text. */
export type Entry = [guide: number, heading: string, id: string, text: string];

export interface SearchIndex {
  guides: { slug: string; title: string; section: string }[];
  entries: Entry[];
}

export const paths = prerender();

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const text = (html: string) =>
  html
    // a block's tag a space between words, an inline one (a code token's span) nothing
    .replace(/<\/?(?:p|li|ul|ol|td|th|tr|table|div|pre|br|h\d|section|article|aside|dd|dt|figure)\b[^>]*>/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? (e[0] === "#" ? String.fromCodePoint(Number(e.slice(1))) : m))
    .replace(/\s+/g, " ")
    .trim();

export const GET = async () => {
  const entries: Entry[] = [];
  for (const [i, g] of GUIDES.entries()) {
    // the guide only: no head tags, scripts, diagrams' drawings, the links to the guides before and after
    const html = await guideHtml(g);
    // the ids the layout gives the headings (pages/docs/layout.tsx): one written in the page, else from the text
    const taken = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!));
    const parts = html.split(/<h[23]\b([^>]*)>([\s\S]*?)<\/h[23]>/);
    entries.push([i, "", "", text(parts[0]!.replace(/<h1\b[\s\S]*?<\/h1>/, ""))]);
    for (let k = 1; k < parts.length; k += 3) {
      const heading = text(parts[k + 1]!);
      let id = /\sid="([^"]+)"/.exec(parts[k]!)?.[1];
      if (id === undefined) {
        id = slug(heading) || "section";
        for (let n = 2; taken.has(id); n++) id = `${slug(heading)}-${n}`;
        taken.add(id);
      }
      entries.push([i, heading, id, text(parts[k + 2]!)]);
    }
  }
  const index: SearchIndex = { guides: GUIDES.map(({ slug, title, section }) => ({ slug, title, section })), entries };
  return Response.json(index);
};
