// Whether an element's `value` (what it stands for in its component's signal) can change while the element is on the
// page. One that cannot is passed as it is; one that may is followed (see $val in src/components/live.ts), at a cost.
import { classify } from "./live";
import { uncomment } from "./props";

const W = "\\w$\\u0080-\\uffff";
const NAME = `[A-Za-z_$\\u0080-\\uffff][${W}]*`;
/** `row`, `row.id`, `row.user!.id`, `row?.id`, `row[0]`: the name it starts from. */
const PATH = new RegExp(`^\\s*(${NAME})(?:\\s*[!?]?\\.\\s*${NAME}|\\s*(?:\\?\\.)?\\[\\s*(?:\\d+|"[^"]*"|'[^']*')\\s*\\])*\\s*!?\\s*$`);
/** An array, an object, a text or a number, written there. */
const WRITTEN = /^\s*(?:Object\s*\.\s*freeze\s*\(\s*)?[[{"'`\d]/;
/** The words that a string may come right after; after any other, a quote is a text's (`Don't`). */
const BEFORE = /(?:^|[^\w$.])(?:return|case|typeof|in|of|else|default|from|import|as|extends|yield|await|new|throw|do|void|delete)$/;

/** May change; does not, but what it holds may be a signal; does not, and it is all written out. */
type Kind = 0 | 1 | 2;
/** What gives a name its value from `from` to `to`: `kind` is found when it is asked for. */
type Giver = { from: number; to: number; kind: () => Kind };

/** A module's code. `stores`: the names of its stores; `props`: whether a name is a component's props, where the JSX being compiled is. */
export class Still {
  private s = "";
  private givers: Map<string, Giver[]> | null | undefined;
  constructor(
    private src: string,
    private stores: readonly string[],
    private props: (name: string) => boolean,
  ) {}

  /**
   * Whether `code`, at `at` in the module, reads nothing that can change: a literal, a name, what a list's item has
   * (the list a signal's, or an array of the module), what an object written in the module has. Not known (a prop, a
   * store, an import, a call, a `.value` that may be a signal's): false.
   */
  of(code: string, at: number): boolean {
    if (!classify(code).live) return true;
    // (a text with some of these in it)
    const text = /^\s*`((?:[^`\\]|\\.)*)`\s*$/s.exec(code)?.[1];
    if (text !== undefined) {
      const parts = [...text.matchAll(/\$\{([^{}`]*)\}/g)];
      return parts.length === text.split("${").length - 1 && parts.every((p) => this.of(p[1]!, at));
    }
    const name = PATH.exec(code)?.[1];
    return name !== undefined && this.name(name, at) >= (/\.\s*value\b/.test(code) ? 2 : 1);
  }

  private name(name: string, at: number): Kind {
    if (this.props(name) || this.stores.includes(name)) return 0;
    const all = (this.givers ??= this.read())?.get(name);
    if (all === undefined) return 0;
    // the innermost that holds `at`
    let k = all.length;
    for (let lo = 0; lo < k; ) {
      const mid = (lo + k) >> 1;
      if (all[mid]!.from <= at) lo = mid + 1;
      else k = mid;
    }
    while (k-- > 0) if (all[k]!.to > at) return all[k]!.kind();
    return 0;
  }

  /** The names the module's code gives, each with where. Null when its brackets do not match (one in a text, `:)`): then nothing is known to be still. */
  private read(): Map<string, Giver[]> | null {
    const s = (this.s = uncomment(this.src));
    const close = new Map<number, number>();
    const open = new Map<number, number>();
    const stack: number[] = [];
    /** each function and each `const`, and where the bracket around it starts (a loop's: the one around the loop, `for (const t of tabs) …`) */
    const heads: { at: number; end: number; in: number | undefined }[] = [];
    const word = new RegExp(`=>|(?<![${W}.])(?:const|let|var)\\s|\\)\\s*(?::[^=;(){}]*)?\\{`, "y");
    for (let k = 0; k < s.length; k++) {
      const c = s[k]!;
      if (c === '"' || c === "'" || c === "`") {
        if (/[\w$\u0080-\uffff]/.test(s[k - 1] ?? "") && !BEFORE.test(s.slice(Math.max(0, k - 12), k))) continue;
        let e = k + 1;
        while (e < s.length && s[e] !== c && (c === "`" || s[e] !== "\n")) e += s[e] === "\\" ? 2 : 1;
        // (a line ends no string: a quote in a text)
        if (s[e] === c) k = e;
        continue;
      }
      if (c === ")" || c === "]" || c === "}") {
        const o = stack.pop();
        if (o === undefined || "([{".indexOf(s[o]!) !== ")]}".indexOf(c)) return null;
        close.set(o, k);
        open.set(k, o);
      }
      if ("=clv)".includes(c) && ((word.lastIndex = k), word.test(s))) heads.push({ at: k, end: word.lastIndex, in: stack.at(c !== ")" && c !== "=" && s[stack.at(-1)!] === "(" ? -2 : -1) });
      if (c === "(" || c === "[" || c === "{") stack.push(k);
    }
    if (stack.length > 0) return null;

    const all = new Map<string, Giver[]>();
    const gives = (code: string, from: number, to: number, kind: (name: string) => Kind) => {
      for (const [name] of code.matchAll(new RegExp(`(?<![${W}.])${NAME}`, "g"))) {
        let k: Kind | undefined;
        const g = { from, to, kind: () => (k ??= ((k = 0), kind(name))) };
        const list = all.get(name);
        list ? list.push(g) : all.set(name, [g]);
      }
    };
    for (const h of heads) {
      const end = h.in === undefined ? s.length : close.get(h.in)!;
      if (s[h.at] === ")") {
        // `function f(t) {`, a method, `catch (e) {`; no `if (…) {`
        const o = open.get(h.at)!;
        const b = h.end - 1;
        if (!/(?<![\w$.])(?:if|while|switch|with|for)\s*$/.test(s.slice(Math.max(0, o - 12), o))) gives(s.slice(o + 1, h.at), o, close.get(b) ?? end, () => 0);
      } else if (s[h.at] === "=") {
        // `(t, i) =>`, `t =>`, `(t): Type =>`
        const b = s.slice(0, h.at).trimEnd().length - 1;
        const p = s[b] === ")" ? b : b - (/\)\s*:[^=;(){}]*$/.exec(s.slice(Math.max(0, b - 200), b + 1))?.[0].length ?? 0) + 1;
        const o = s[p] === ")" ? open.get(p)! : undefined;
        const from = o ?? b + 1 - (new RegExp(`${NAME}$`).exec(s.slice(Math.max(0, b - 80), b + 1))?.[0].length ?? 0);
        const params = o === undefined ? s.slice(from, b + 1) : s.slice(o + 1, p);
        // (its body: a block, or up to the end of the bracket it is in, at most)
        const body = h.end + /^\s*/.exec(s.slice(h.end, h.end + 200))![0].length;
        const first = new RegExp(`^\\s*(${NAME})\\s*(?:[,:?]|$)`).exec(params)?.[1];
        gives(params, from, s[body] === "{" ? (close.get(body) ?? end) : end, (name) => (name === first ? this.row(from) : 0));
      } else {
        // `const t = …`, `const { t } = …`, `for (const t of …)`
        const one = new RegExp(`\\s*(${NAME})\\s*(?::[^=;]*)?=(?![=>])\\s*`, "y");
        one.lastIndex = h.end;
        const m = one.exec(s);
        if (m !== null) gives(m[1]!, h.at, end, () => this.written(h.end + m[0].length, close));
        else gives(s.slice(h.end, h.end + 400).split(/[;=]|\bof\b|\bin\b/, 1)[0]!, h.at, end, () => 0);
      }
    }
    for (const list of all.values()) list.sort((a, b) => a.from - b.from);
    return all;
  }

  /** An array or an object written at `at`, with no getter, and nothing of a store, a prop or another's spread in it. */
  private written(at: number, close: Map<number, number>): Kind {
    const init = this.s.slice(at, at + 200);
    if (!WRITTEN.test(init)) return 0;
    const o = at + init.search(/[[{"'`\d]/);
    const code = this.s.slice(o, close.get(o) ?? o);
    if (/\bget\s+[\w$["']|\.\.\./.test(code) || this.reads(code)) return 0;
    return this.plain(code);
  }

  /** 2 with only literals in it: no name nor call, which may be a signal. */
  private plain(code: string): Kind {
    const bare = code.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`$]*`/g, "0").replace(new RegExp(`${NAME}\\s*:`, "g"), "");
    return /[(`]/.test(bare) || bare.replace(/\b(?:true|false|null|undefined|as|const)\b/g, "").search(/[A-Za-z_$\u0080-\uffff]/) !== -1 ? 1 : 2;
  }

  /** Whether `code` names a store or the props. */
  private reads(code: string): boolean {
    for (const [name] of code.matchAll(new RegExp(`(?<![${W}.])${NAME}`, "g"))) if (this.props(name) || this.stores.includes(name)) return true;
    return false;
  }

  /** The item of a list, the first parameter of the function at `at`: `list.map(`, `<For each={list}>{`. */
  private row(at: number): Kind {
    const head = this.s.slice(Math.max(0, at - 400), at);
    const from = at - head.length;
    const map = /\.\s*(?:map|flatMap)\s*(?:<[^()]*>\s*)?\(\s*(?:async\s*)?$/.exec(head);
    if (map !== null) return this.list(this.s.slice(this.start(from + map.index), from + map.index), from + map.index);
    const For = /<For(?=[\s>])((?:[^<>{}]|\{[^{}]*\})*)>\s*\{\s*$/.exec(head);
    const each = For === null || /\sby\s*=/.test(For[1]!) ? null : /\seach\s*=\s*\{([^{}]*)\}/.exec(For[1]!);
    return each === null ? 0 : this.list(each[1]!, from + For!.index);
  }

  /** A list's code: a signal's, or an array of the module (what `filter` and the like give of it, too). */
  private list(code: string, at: number): Kind {
    if (this.reads(code)) return 0;
    if (/\.value\b/.test(code)) return 1;
    if (/^\s*\[/.test(code)) return this.plain(code);
    const root = new RegExp(`^\\s*(${NAME})`).exec(code)?.[1];
    return root === undefined ? 0 : this.name(root, at);
  }

  /** Where the member path or the array that ends at `end` starts. */
  private start(end: number): number {
    const s = this.s;
    let k = end;
    for (;;) {
      while (/\s/.test(s[k - 1] ?? "")) k--;
      const c = s[k - 1] ?? "";
      if (c === ")" || c === "]") {
        let depth = 0;
        do {
          k--;
          if (")]}".includes(s[k]!)) depth++;
          else if ("([{".includes(s[k]!)) depth--;
        } while (depth > 0 && k > 0);
      } else if (/[\w$\u0080-\uffff.?!]/.test(c)) k--;
      else return k;
      // (what comes before a name, after a space: another word, `return list.map(…)`)
      if (/[\w$\u0080-\uffff]/.test(s[k] ?? "") && /\s/.test(s[k - 1] ?? "") && !/[.]\s*$/.test(s.slice(Math.max(0, k - 20), k))) return k;
    }
  }
}
