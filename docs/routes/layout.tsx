// The site's frame, around every page.
import { For, onCleanup, onMount, signal } from "fk";
import { match } from "fk/router";
import { LOGO_PATHS, LOGO_VIEW_BOX } from "../logo/shape";
import { SITE } from "../pages/seo";
import { cue, sound, startSound, toggleSound } from "../sound";

/**
 * The reader's theme, before the page is painted: their choice (kept in
 * localStorage), else the system's (the CSS's prefers-color-scheme). Inline,
 * so a reader who chose dark never sees the light page first.
 */
const THEME = `try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}`;

const Sun = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);
const Moon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
  </svg>
);
const GitHub = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 .5a11.5 11.5 0 0 0-3.6 22.4c.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.3 1.2a11.4 11.4 0 0 1 6 0C17.3 3.6 18.3 4 18.3 4c.6 1.6.2 2.8.1 3.1.8.8 1.2 1.8 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);

const Speaker = (p: { on: boolean }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M11 5 6 9H3v6h3l5 4V5Z" />
    {p.on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m16 9 6 6M22 9l-6 6" />}
  </svg>
);

/** The site's sounds, off by default: its icon shows the state, the choice kept for the next visit (see sound.ts). */
const SoundButton = () => {
  onMount(startSound);
  return (
    <button
      class="icon-button"
      type="button"
      aria-pressed={sound.value ? "true" : "false"}
      aria-label={sound.value ? "Sound on: turn it off" : "Sound off: turn it on"}
      title={sound.value ? "Sound on" : "Sound off"}
      onClick={toggleSound}
    >
      <Speaker on={sound.value} />
    </button>
  );
};

/**
 * fk's monogram: Geist's own f and k, the f descending (its top turned 180°), its crossbar run into the k,
 * slanted 12° (made by docs/logo/build.ts). One shape in the text's color; on hover a band of light sweeps across it,
 * a little over half the logo's width, from its left edge.
 */
const [LOGO_X, LOGO_Y, LOGO_W, LOGO_H] = LOGO_VIEW_BOX.split(" ").map(Number) as [number, number, number, number];
const Logo = () => (
  <a href="/docs/introduction" class="logo" aria-label="fk: the docs">
    <svg viewBox={LOGO_VIEW_BOX} aria-hidden="true">
      <defs>
        <clipPath id="fk-logo-shape">
          <For each={LOGO_PATHS}>{(d: string) => <path d={d} />}</For>
        </clipPath>
        <linearGradient id="fk-logo-shine" gradientTransform="rotate(12)">
          <stop offset="0" stop-color="var(--logo-shine)" stop-opacity="0" />
          <stop offset="0.5" stop-color="var(--logo-shine)" />
          <stop offset="1" stop-color="var(--logo-shine)" stop-opacity="0" />
        </linearGradient>
      </defs>
      <g fill="currentColor">
        <For each={LOGO_PATHS}>{(d: string) => <path d={d} />}</For>
      </g>
      <g clip-path="url(#fk-logo-shape)">
        <rect class="shine" x={LOGO_X} y={LOGO_Y} width={LOGO_W * 0.55} height={LOGO_H} fill="url(#fk-logo-shine)" />
      </g>
    </svg>
  </a>
);

/** Light or dark: the button shows the other one; the choice kept for the next visit. */
const ThemeButton = () => {
  const dark = signal(false);
  onMount(() => {
    const set = document.documentElement.dataset.theme;
    dark.value = set !== undefined ? set === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const toggle = () => {
    const next = !dark.value;
    dark.value = next;
    cue(next ? "dark" : "light");
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {}
  };
  return (
    <button class="icon-button" type="button" aria-label={dark.value ? "Light theme" : "Dark theme"} onClick={toggle}>
      {dark.value ? <Sun /> : <Moon />}
    </button>
  );
};

// the search's dialog: its code loaded when the reader first searches (or points at the button)
const search = () => import("../pages/search");

const Glass = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

/** The search's button: a click, "/" or Ctrl+K (⌘K) opens the dialog. */
const SearchButton = () => {
  const open = () => void search().then((m) => m.openSearch());
  onMount(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        open();
      }
    };
    addEventListener("keydown", key);
    onCleanup(() => removeEventListener("keydown", key));
  });
  return (
    <button class="search-button" type="button" aria-label="Search the docs" onClick={open} onMouseEnter={() => void search()}>
      <Glass />
      <span>Search</span>
      <kbd>/</kbd>
    </button>
  );
};

export default (p: { children?: any }) => {
  // the sections: active on every page under them (a single page gets aria-current from the router)
  const docs = match("/docs", false);
  const lab = match("/lab", false);
  return (
    <div class="site">
      <html lang="en" />
      <meta property="og:site_name" content="fk" />
      <meta property="og:type" content="website" />
      <meta property="og:image" content={`${SITE}/og.png`} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content="fk, the reactive web framework for Bun" />
      <meta name="twitter:card" content="summary_large_image" />
      <script innerHTML={THEME} />
      <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
      <link rel="preload" as="font" type="font/woff2" href="/fonts/geist.woff2" crossorigin="" />
      <link rel="preload" as="font" type="font/woff2" href="/fonts/geist-mono.woff2" crossorigin="" />
      <link rel="stylesheet" href="/style.css" />
      <header class="top">
        <Logo />
        <nav>
          <a href="/docs/introduction" class={{ active: docs.value }}>Docs</a>
          <a href="/components">Components</a>
          <a href="/benchmarks">Benchmarks</a>
          {/* (the Lab in fk dev only: a build has none) */}
          {process.env.NODE_ENV !== "production" && <a href="/lab" class={{ active: lab.value }}>Lab</a>}
        </nav>
        <div class="end">
          <SearchButton />
          <a class="icon-button" href="https://github.com/KaikSelhorst/fk" rel="external" aria-label="GitHub">
            <GitHub />
          </a>
          <SoundButton />
          <ThemeButton />
        </div>
      </header>
      {p.children}
    </div>
  );
};
