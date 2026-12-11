// A code block with syntax colors (GitHub's light and dark pair, style.css): tokenized the
// same way on the server and in the browser, so hydration takes it over.
import { signal } from "fk";
import { cue } from "./sound";

const TSX =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|from|export|default|const|let|var|function|return|async|await|new|if|else|for|of|in|true|false|null|undefined|type|interface|extends|as)\b|(<\/?[A-Za-z][\w.:-]*|\/?>)|\b(\d+(?:\.\d+)?)\b|([A-Za-z_$][\w$]*)(?=\s*\()/g;
/** CSS: comments, strings, at-rules, selectors' attributes and pseudo-classes, numbers, properties. */
const CSS_RE =
  /(\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(@[\w-]+)|(\[[^\]\n]*\]|::?[a-z][\w-]*(?:\([^)\n]*\))?)|((?<![\w-])-?\d*\.?\d+(?:px|rem|em|ms|s|%|vh|vw|deg|fr)?)|([a-z-]+)(?=\s*:\s)/g;
const SH = /(#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'[^'\n]*')|^(\s*)(bun|fk|cd|npm)\b/gm;

const KIND = ["comment", "string", "keyword", "type", "number", "function"];

/** The code as text and colored spans. */
export function tokens(code: string, lang: string): any[] {
  // prose (a CLAUDE.md): no colors
  if (lang === "text") return [code];
  const out: any[] = [];
  let at = 0;
  const re = lang === "sh" ? SH : lang === "css" ? CSS_RE : TSX;
  re.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(code)) !== null; ) {
    if (m[0] === "") {
      re.lastIndex++;
      continue;
    }
    if (m.index > at) out.push(code.slice(at, m.index));
    if (lang === "sh") {
      if (m[1] !== undefined) out.push(<span class="tok-comment">{m[1]}</span>);
      else if (m[2] !== undefined) out.push(<span class="tok-string">{m[2]}</span>);
      else {
        if (m[3]) out.push(m[3]);
        out.push(<span class="tok-function">{m[4]}</span>);
      }
    } else {
      const k = m.slice(1).findIndex((g) => g !== undefined);
      out.push(<span class={`tok-${KIND[k]}`}>{m[0]}</span>);
    }
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push(code.slice(at));
  return out;
}

/** `<Code>{`…`}</Code>`: the text's common indentation and blank ends removed. */
export function Code(p: { children: string; lang?: "tsx" | "sh" | "css" | "text"; title?: string }) {
  const text = dedent(p.children);
  const copied = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    cue("copy");
    copied.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied.value = false), 1500);
  };
  return (
    <figure class={{ code: true, titled: !!p.title }} data-lang={p.lang ?? "tsx"}>
      {p.title ? <figcaption>{p.title}</figcaption> : null}
      <button type="button" class="copy" onClick={copy} aria-label={copied.value ? "Copied" : "Copy the code"}>
        {copied.value ? "Copied" : "Copy"}
      </button>
      <pre>
        <code>{tokens(text, p.lang ?? "tsx")}</code>
      </pre>
    </figure>
  );
}

/** The text without its common indentation and blank ends. */
function dedent(text: string): string {
  const lines = text.replace(/^\n+|\s+$/g, "").split("\n");
  const indent = Math.min(...lines.filter((l) => l.trim() !== "").map((l) => l.match(/^ */)![0].length));
  return lines.map((l) => l.slice(indent)).join("\n");
}
