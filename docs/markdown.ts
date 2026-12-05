// A guide as Markdown, for AI assistants and readers that want text: made from the HTML the
// guide renders (the same page the reader sees), its code blocks with their language and title.
// Used by /docs/<guide>.md, /llms-full.txt and the search's index.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const unescape = (s: string) => s.replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? (e[0] === "#" ? String.fromCodePoint(Number(e.slice(1))) : m));

/** A guide's HTML without what is not its text: comments, scripts, drawings, buttons, the links to the guides around it. */
export const content = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|svg|title|nav|button)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<(meta|link)\b[^>]*>/g, "");

/** Inline HTML as Markdown: code, bold, italics, links (made absolute with `site`), line breaks. */
function inline(html: string, site: string): string {
  // code apart until the tags are gone: its text may be markup (`<title>`)
  const codes: string[] = [];
  const text = html
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/g, (_, c: string) => {
      const t = unescape(c.replace(/<[^>]*>/g, ""));
      const ticks = t.includes("`") ? "``" : "`";
      codes.push(ticks + (ticks === "``" ? ` ${t} ` : t) + ticks);
      return `\u0000${codes.length - 1}\u0000`;
    })
    .replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/g, "**$2**")
    .replace(/<(i|em)\b[^>]*>([\s\S]*?)<\/\1>/g, "*$2*")
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href: string, text: string) => `[${text}](${href.startsWith("/") ? site + href : href})`)
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<[^>]*>/g, "");
  return unescape(text)
    .replace(/[ \t\n]+/g, " ")
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => codes[Number(i)]!)
    .trim();
}

/** A table as Markdown: its first row the header. */
function table(html: string, site: string): string {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1]!.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => inline(c[1]!, site).replace(/\|/g, "\\|")));
  if (rows.length === 0) return "";
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(rows[0]!), line(rows[0]!.map(() => "---")), ...rows.slice(1).map(line)].join("\n");
}

/** A guide's HTML (`content`'s) as Markdown; its links absolute with `site` ("https://fk.selhorst.dev"). */
export function markdown(html: string, site: string): string {
  const out: string[] = [];
  // a diagram's or a demo's labels and buttons are the drawing's, not the guide's text
  html = html.replace(/<figure\b[^>]*class="(?:diagram|demo)\b[\s\S]*?<\/figure>/g, "");
  // the blocks, in order: a code block, a table, a list, a heading, a paragraph
  const BLOCK = /<figure\b[^>]*data-lang="(\w+)"[^>]*>([\s\S]*?)<\/figure>|<table\b[^>]*>([\s\S]*?)<\/table>|<(ul|ol)\b[^>]*>([\s\S]*?)<\/\4>|<h([1-4])\b[^>]*>([\s\S]*?)<\/h\6>|<p\b([^>]*)>([\s\S]*?)<\/p>/g;
  for (const m of html.matchAll(BLOCK)) {
    if (m[1] !== undefined) {
      const title = /<figcaption>([\s\S]*?)<\/figcaption>/.exec(m[2]!)?.[1];
      const code = unescape(/<pre\b[^>]*>([\s\S]*?)<\/pre>/.exec(m[2]!)?.[1]?.replace(/<[^>]*>/g, "") ?? "");
      // a terminal's commands are shell; else the file's extension, else the block's language
      const lang = m[1] === "sh" || title === "terminal" || /^\$ /.test(code) ? "sh" : (title !== undefined && /\.(\w+)$/.exec(unescape(title))?.[1]) || m[1];
      out.push((title !== undefined ? `${unescape(title)}:\n\n` : "") + "```" + lang + "\n" + code.replace(/\n+$/, "") + "\n```");
    } else if (m[3] !== undefined) out.push(table(m[3], site));
    else if (m[4] !== undefined) {
      const items = [...m[5]!.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((li, i) => `${m[4] === "ol" ? `${i + 1}.` : "-"} ${inline(li[1]!, site)}`);
      out.push(items.join("\n"));
    } else if (m[6] !== undefined) out.push(`${"#".repeat(Number(m[6]))} ${inline(m[7]!, site)}`);
    else {
      const text = inline(m[9]!, site);
      if (text !== "") out.push(/class="note"/.test(m[8]!) ? `> ${text}` : text);
    }
  }
  return out.join("\n\n") + "\n";
}
