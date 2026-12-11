// The Lab's study of "Dialogs and popovers": /lab/dialog-popover (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "dialog-popover",
  title: "Dialogs and popovers",
  question:
    "How does an app show a modal dialog or a popover (a menu's panel, a date picker) whose open state its code reads " +
    "and sets, with focus, Esc, a click outside, the page behind and an exit animation right, unstyled?",
  status: "decided",
  chosen: "attributes",
  criteria: [
    { key: "platform", label: "Platform", hint: "how much is HTML the browser already runs, and not fk's API" },
    { key: "state", label: "State", hint: "whether the app reads and sets the open state as it reads any other" },
  ],
  notes: [
    "The first of fk's unstyled components (Base UI, Radix and React Aria's kind): the parts a design system styles " +
      "itself. Dialog and popover first, as the two that the platform covers most; menus, selects and comboboxes " +
      "after, on what this study decides.",
    "The platform has both now: `<dialog>` with `showModal()` (the top layer, the rest of the page inert, focus " +
      "moved in and given back, Esc), the `popover` attribute (the top layer, a click outside and Esc close it), " +
      "`commandfor` and `command` to open either from a button without JavaScript (Baseline since January 2026), `closedby=\"any\"` for a dialog closed by a click outside (Chromium and Firefox, not " +
      "Safari), CSS anchor positioning (Chromium, Safari 26, Firefox 147, partial in places) and `interestfor` for a " +
      "popover on hover (Chromium only).",
    "Base UI declines `<dialog>` (mui/base-ui #485, its most-voted performance issue), as React Aria does, for three " +
      "reasons: the top layer does not get along with other layers (an extension's, a toast's), the exit cannot be " +
      "animated in enough browsers, and the page behind still scrolls. Each measured here, in Edge 158 (a page of " +
      "HTML, real input through DevTools: wheel, clicks, Esc).",
    "The top layer, measured: an element outside the modal (a third party's, `position: fixed`, the largest " +
      "z-index) is under it, its clicks never reach it and it takes no focus; a popover outside the modal, shown " +
      "after it, opens but is inert all the same. A popover inside the modal (a toast moved into it) is on top and " +
      "takes clicks. So what must stay usable over a modal goes inside the topmost one: fk's Portal moves its nodes " +
      "when its `mount` changes (a signal), nothing made again. An extension's own overlay stays under it: no " +
      "library answer there either, Base UI's #3750 (a floating button outside a modal) is declined too.",
    "The exit, measured: a modal kept open while its exit plays, then `close()`: the Esc's `cancel` prevented, the " +
      "animation run while it is still modal and on top (opacity 0.51 at 150 ms of 300), then closed: focus back to " +
      "the trigger, 301 ms after the Esc. That works wherever `<dialog>` does; the CSS-only exit (`overlay` and " +
      "`display` with `allow-discrete`) needs `overlay`, Chromium's only. A second Esc during the exit closes it at " +
      "once (a `cancel` is only cancelable once per user activation): the exit cut short, focus still back.",
    "The page behind, measured: it scrolls (600 px on a wheel); `html:has(dialog:modal) { overflow: hidden }` stops " +
      "it (0 px), and `html { scrollbar-gutter: stable }` keeps the content from moving as the scrollbar goes (a " +
      "right-aligned element: 15 px without, 0 with). Two lines of CSS, no JavaScript; the cost is the gutter kept " +
      "on a page that does not scroll. iOS not measured: Radix (react-remove-scroll) and Base UI (#1893, #1888) both " +
      "had bugs there.",
    "Focus and nesting, measured: focus moves to the first control on `showModal()` and back to the trigger on Esc " +
      "or `close()`; nested modals each opened by a click close one Esc at a time, focus back at each level. Opened " +
      "from code without a click between them, one Esc closes both (the browser groups close requests made without " +
      "a user activation): to document. A modal removed from the page while open frees the page but leaves focus " +
      "on the body: what fk builds closes it first.",
    "Popovers, measured: `commandfor` opens one; with `position-area: bottom` and no `anchor-name` it sits right " +
      "under its button (0 px: the implicit anchor of its invoker); Esc closes it and focus goes back; a popover " +
      "inside another keeps the parent open while the child is clicked, and a click outside closes both.",
    "What the others carry for the same app (a trigger, a popup with a title and a close button; gzip over React " +
      "alone, Bun minified): Base UI 1.9.0 Dialog 24.5 kB, Popover 39.7 kB, both 41.7 kB; Radix Dialog 17.4 kB, " +
      "Popover 27.5 kB, both 28.2 kB. Users feel it: Base UI #3688 (a menu moved from Radix: 70 → 150 kB minified), #1792 (a " +
      "simple menu ships submenus, hover and context menus).",
    "Prototypes of the three fk options, each the same app (a dialog with a title and a Close button, a popover " +
      "with its own; both signals; Esc, a click outside, the exit before close, `closedby`'s fallback), against that " +
      "app's markup without any behavior (4,054 B gzip): functions on the elements +592 B, attributes +798 B (built " +
      "in the compiler: src/components/popup.ts), parts +3,391 B. An app without them: 0 B (none of src/components/popup.ts in its bundle). " +
      "Each built and run in Edge with the same script, the same results: a click opens (focus in), Esc sets the " +
      "signal at once and closes after the exit (opacity 0.18 at 150 ms of 300, focus back to the button), a click " +
      "outside and the Close button too, the signal set from code opens it; the popover's button toggles it, is " +
      "`expanded` in the accessibility tree while it is open, a click outside and its Close button close it.",
    "DX, counted on that app: what it writes beyond the elements and the signals. Functions: `ref={modal(prefs)}`, " +
      "an `onClick` per button, an id and `aria-labelledby`, `aria-haspopup`, and for the popover an id, " +
      "`commandfor` and `command` on each button: 13 things, two ways to open (an `onClick` for the dialog, " +
      "`commandfor` for the popover). A popover opened by an `onClick` that toggles its signal reopens at once when " +
      "its button is clicked while open (the click outside closes it on `pointerdown`, the click opens it again): " +
      "only a `commandfor` or `popovertarget` button is spared, and nothing tells the app. Attributes: `modal`, " +
      "`popover`, `opens` on each opening button, `closes` on each closing one: 6, one way, no id (the heading names " +
      "the dialog, the button is the popover's invoker through `popoverTargetElement`). Parts: 9 components to know " +
      "(Root, Trigger, Popup, Title, Close, twice), 2 Roots. Base UI's: 14 parts of 8 names (Root, Trigger, Portal, " +
      "Backdrop, Popup, Title, Close; Popover's Positioner, no Backdrop).",
    "To try the attributes' prototype: /lab/demo/dialog-popover in fk dev (docs/routes/lab/demo/dialog-popover.tsx): " +
      "a dialog with a dialog inside, a menu and a popover of text, their signals and every change shown as it " +
      "happens. Checked there in Edge: Esc closes the inner dialog only, focus back to its button, then the outer; " +
      "the menu sits 6 px under its button (its implicit anchor, no anchor-name); a menu item opens the dialog; " +
      "opened from code with the page scrolled, the page stays put under the wheel.",
    "shadcn's Dialog ported (its parts, its Tailwind v4 classes, its \"Edit profile\" example), built and run in " +
      "Edge: `Dialog` gives its signal (the app's, or its own) through a context, `DialogTrigger` and `DialogClose` " +
      "are the app's Button with `opens`/`closes`, `DialogContent` a <dialog modal>; Portal and Overlay are gone " +
      "(the top layer, `backdrop:`), the animations are `starting:open:` and `data-closing:` (opacity and scale, " +
      "closed 202 ms after Esc). It needed `opens` to reach a <button> through a component's spread: the " +
      "compiler makes the attributes given to a component one `ref`, which the spread applies to its element as " +
      "any ref (a hook in `$spread` instead cost every app with a spread +30 B gzip; the ref, 0 B). Two traps for a port, measured: shadcn's `grid` shows a closed <dialog> (an author's `display` " +
      "beats the browser's `display: none`: `open:grid` instead), and Tailwind's preflight zeroes the margin that " +
      "centers it (`m-auto`).",
    "Found writing the parts' prototype: `<Ctx value={{ open, id: next() }}>` gives each read a new object (a " +
      "provider's value stays live, see `context`), so each part saw another id and the title was linked to none. " +
      "Parts would need their state made once, outside the JSX: a trap fk's `context` sets for any app, to note there.",
    "Open in the attributes' prototype: `opens` on a popover toggles it (Base UI's trigger does), `toggles` may say " +
      "it better; `popover={signal}` gives a new meaning to an HTML attribute (a string or `true` stays the " +
      "attribute); a popover closed by a click outside or Esc is hidden at once, its exit not played (the platform " +
      "hides it before fk hears; the CSS's `overlay` and `allow-discrete` animate it in Chromium); without the " +
      "compiler (`h()`, FK_COMPILE=0) and in a spread they are plain attributes yet; the server writes no " +
      "`commandfor`, so nothing opens before hydration, as with every option but the platform's own.",
    "Decided: the attributes, made the pattern of every fk component (GUIDELINES.md, \"Components\"): the state the " +
      "app's signal, `value` for what an element stands for, the platform's elements, styled by HTML's and ARIA's " +
      "state. Built on it, each its module in src/components/ (gzip over the same app without): dialog +926 B, " +
      "popover +810 B, menu +1,260 B, tooltip +810 B, toast +649 B, details +873 B, tabs +1,456 B, toggle +319 B, listbox +749 B; 0 B for an app without them. The docs use them: " +
      "the search (modal, combobox), the Lab's options (toggle, tabs), the benchmarks' groups (toggle).",
    "Not measured yet: Safari (no `closedby`: the prototype's click on the backdrop instead) and " +
      "Firefox (anchor positioning partial), iOS (the page behind with the keyboard open, VoiceOver), a screen " +
      "reader on each, and the cost of 2,000 popover triggers on a page (Base UI #3444: its tooltips were 2× " +
      "Radix's at that count).",
    "Tooltips (a popover on hover or focus) are a study of their own: `interestfor` is Chromium's only, and a " +
      "fallback means hover intent in JavaScript (Base UI's delays and safe polygon).",
  ],
  frameworks: [
    {
      name: "Base UI",
      code: `import { Dialog } from "@base-ui/react/dialog";

<Dialog.Root>
  <Dialog.Trigger>Open</Dialog.Trigger>
  <Dialog.Portal>
    <Dialog.Backdrop />
    <Dialog.Popup>
      <Dialog.Title>Notifications</Dialog.Title>
      <Dialog.Close>Close</Dialog.Close>
    </Dialog.Popup>
  </Dialog.Portal>
</Dialog.Root>`,
      complaints: [
        "Bundle size: a menu moved from Radix grew from 70 to 150 kB minified (#3688); optional features (hover, " +
          "submenus, detached triggers) cannot be left out (#1792)",
        "Focus, nesting and iOS: the most frequent bugs (45 on returning focus, 45 on nested popups, 33 on iOS, 18 " +
          "on the scroll lock), still open ones among them (#6492, #6037, #5794)",
        "Its own focus trap cannot leave an element outside a modal usable (#3750)",
        "The state is not readable from the outside: no context hooks (#4329), the `render` prop's function instead",
      ],
    },
    {
      name: "Radix",
      code: `import * as Dialog from "@radix-ui/react-dialog";

<Dialog.Root>
  <Dialog.Trigger>Open</Dialog.Trigger>
  <Dialog.Portal>
    <Dialog.Overlay />
    <Dialog.Content>
      <Dialog.Title>Notifications</Dialog.Title>
      <Dialog.Close>Close</Dialog.Close>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>`,
      complaints: [
        "`pointer-events: none` left on the body after a dialog closes (#1241, 108 comments; again with a popover " +
          "inside, #3445)",
        "A popover inside a dialog does not scroll (#1159, still open)",
        "Its page-wide pointer lock conflicts with other libraries' modals (#2122); a dialog opened from a menu item " +
          "freezes the page (#3317)",
      ],
    },
  ],
  options: [
    {
      id: "platform-docs",
      name: "The platform as it is, and the docs",
      summary:
        "No API: the app writes `<dialog>` and `popover` with `commandfor`, and the docs give the CSS (the page " +
        "behind, the exit) and the patterns (the Esc's `cancel` for an exit, a toast moved into the open modal).",
      code: `<button commandfor="prefs" command="show-modal">Preferences</button>
<dialog id="prefs" closedby="any" aria-labelledby="prefs-title">
  <h2 id="prefs-title">Preferences</h2>
  <button commandfor="prefs" command="close">Close</button>
</dialog>

/* the app's CSS */
html { scrollbar-gutter: stable; }
html:has(dialog:modal) { overflow: hidden; }`,
      pros: [
        "0 B, nothing to learn but HTML; works before JavaScript loads",
        "Every behavior the browser's: focus, Esc, nesting, the top layer",
      ],
      cons: [
        "The open state is the element's, not a signal: code that must know (a URL, a counter) listens to " +
          "`toggle` and `close` itself",
        "An exit animation, Safari's click outside and the ids are written again in every app",
      ],
      cost: "0 B",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, platform: 5, state: 1 },
    },
    {
      id: "functions",
      name: "`modal(open)` and `popover(open)` on the elements",
      summary:
        "Two functions from an fk module, given to `ref`: the element stays the platform's, written in the JSX as " +
        "HTML, and fk ties it to a signal both ways (the signal opens and closes it; Esc, a click outside or " +
        "`close()` set the signal). The exit plays before `close()` (`data-closing` and the element's animations, or " +
        "`leave`), and `closedby`'s fallback is a click on the backdrop where it is missing.",
      code: `import { signal } from "fk";
import { modal, popover } from "fk/ui";

const prefs = signal(false);

<button onClick={() => (prefs.value = true)}>Preferences</button>
<dialog ref={modal(prefs)} aria-labelledby="prefs-title">
  <h2 id="prefs-title">Preferences</h2>
  <button onClick={() => (prefs.value = false)}>Close</button>
</dialog>

<button commandfor="menu" command="toggle-popover">Menu</button>
<div id="menu" ref={popover(open)}>…</div>`,
      pros: [
        "The JSX is HTML: what a reader sees is what the browser runs (rule 2)",
        "The state is a signal like any other: read it, set it, put it in the URL",
        "Measured: +592 B gzip for both, against Base UI's 41.7 kB and Radix's 28.2 kB for the same app",
        "Each function a separate import: an app with dialogs only carries no popover code",
      ],
      cons: [
        "The ids and `aria-labelledby` are still the app's to write",
        "`ref` with a function that returns a function: a pattern to learn (no other fk API is written so)",
        "Two ways to open: an `onClick` setting the signal, or `commandfor`; a popover's `onClick` toggle reopens it " +
          "at once (the trap above), unless the app knows to use `commandfor`",
        "Menus, selects and comboboxes need more than an element (items, keyboard, typeahead): parts there anyway",
      ],
      cost: "Measured (prototype): +592 B gzip for an app with a dialog and a popover; 0 B without",
      scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 3, platform: 5, state: 5 },
    },
    {
      id: "attributes",
      name: "`modal`, `popover`, `opens` and `closes`: attributes the compiler sees",
      summary:
        "As `enter` and `leave`: `<dialog modal={signal}>` is a modal while the signal is true, `<div " +
        "popover={signal}>` a popover; `<button opens={signal}>` and `closes={signal}` its buttons. fk ties them: " +
        "Esc, a click outside or `close()` set the signal false; the exit plays before it closes (`data-closing` and " +
        "the element's animations); the dialog's first heading names it; a popover's button is its invoker " +
        "(`popoverTargetElement`: no reopening on its click, `expanded` for screen readers), a dialog's has " +
        "`aria-haspopup`. Only an app with them carries the code.",
      code: `import { signal } from "fk";

const prefs = signal(false);
const menu = signal(false);

<button opens={prefs}>Preferences</button>
<dialog modal={prefs}>
  <h2>Preferences</h2>
  <button closes={prefs}>Close</button>
</dialog>

<button opens={menu}>Menu</button>
<div popover={menu}>…</div>

/* the app's CSS: the page behind, the exit */
html { scrollbar-gutter: stable; }
html:has(dialog:modal) { overflow: hidden; }
dialog { transition: opacity 200ms; }
dialog[data-closing] { opacity: 0; }`,
      pros: [
        "One way to open and close, the same for a dialog and a popover: the signal, or a button naming it",
        "No id, no ARIA to write: the heading names the dialog, the button is the popover's invoker",
        "The JSX is still HTML's elements, the state a signal the app reads and sets",
        "Measured: +798 B gzip for both (0 B without), against Base UI's 41.7 kB and Radix's 28.2 kB",
        "Typed: `modal` only on a <dialog>, `opens` and `closes` only on a <button>, each a Signal<boolean>",
      ],
      cons: [
        "Four attributes the compiler gives a meaning; `popover` an HTML one given another",
        "+206 B over the functions' (the buttons tied to their popup, the heading found)",
        "Not yet without the compiler or in a spread; a popover's exit not played on a click outside or Esc",
      ],
      cost: "Measured (prototype, src/components/popup.ts): +798 B gzip for an app with a dialog and a popover; 0 B without",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 3, platform: 5, state: 5 },
      recommended: true,
    },
    {
      id: "parts",
      name: "Components in parts over the platform's elements",
      summary:
        "Base UI's shape (`Dialog.Root`, `Trigger`, `Popup`, `Title`, `Close`) rendering `<dialog>` and `popover`: " +
        "the parts share the state and wire the ids and ARIA between them. The open state a signal the app may pass.",
      code: `import { signal } from "fk";
import { Dialog } from "fk/ui";

const prefs = signal(false);

<Dialog.Root open={prefs}>
  <Dialog.Trigger>Preferences</Dialog.Trigger>
  <Dialog.Popup>
    <Dialog.Title>Preferences</Dialog.Title>
    <Dialog.Close>Close</Dialog.Close>
  </Dialog.Popup>
</Dialog.Root>`,
      pros: [
        "The ids and ARIA wired by fk: a title and a description cannot be left unlinked",
        "Familiar to Base UI and Radix users; one shape for every component, menus and selects included",
      ],
      cons: [
        "Measured: +3,391 B gzip, 4.2× the attributes' for the same behavior",
        "A component per element: the JSX no longer reads as HTML; styling needs each part's element known",
        "Two ways to open one (a Trigger, or the signal) unless one goes (rule 1)",
      ],
      cost: "Measured (prototype): +3,391 B gzip for an app with a dialog and a popover",
      scores: { dx: 4, performance: 5, size: 4, effort: 3, familiar: 5, platform: 3, state: 4 },
    },
    {
      id: "javascript",
      name: "A modal and a popover of fk's own, in JavaScript",
      summary:
        "Base UI's and Radix's way: a `div role=\"dialog\"`, a focus trap, the rest of the page made inert, the " +
        "scroll locked in JavaScript, positioning computed (Floating UI's kind), each behavior fk's.",
      code: `<Dialog.Root>
  <Dialog.Trigger>Preferences</Dialog.Trigger>
  <Dialog.Portal><Dialog.Popup>…</Dialog.Popup></Dialog.Portal>
</Dialog.Root>`,
      pros: [
        "Every browser behaves the same, whatever the platform ships",
        "An element outside a modal can be left usable (Base UI #3750, which Base UI itself declines)",
      ],
      cons: [
        "The bugs both libraries keep fixing are in exactly this code: focus return, nesting, iOS, the scroll lock " +
          "(Base UI), the body's pointer lock left behind (Radix #1241)",
        "Tens of kB: Base UI's dialog and popover 41.7 kB gzip, Radix's 28.2 kB",
      ],
      cost: "Reference: Base UI 41.7 kB gzip and Radix 28.2 kB for a dialog and a popover",
      scores: { dx: 4, performance: 3, size: 1, effort: 1, familiar: 5, platform: 1, state: 4 },
    },
  ],
};
