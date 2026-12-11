// The components' pages (/components/<slug>), in the order of their sidebar and of each one's previous and
// next links: each a route file of its own (routes/components/<slug>.tsx), so a page loads its own code only.

export interface ComponentDoc {
  slug: string;
  title: string;
  group: string;
  /** what it is, in a line (the overview's cards) */
  blurb: string;
  /** the attributes it is written with */
  attrs: string[];
}

export const COMPONENTS: ComponentDoc[] = [
  { slug: "dialog", title: "Dialog", group: "Overlays", blurb: "A modal <dialog>, opened and closed by its buttons, Esc or a click outside.", attrs: ["modal", "opens", "closes"] },
  { slug: "popover", title: "Popover", group: "Overlays", blurb: "Content over the page, under its button, closed by a click anywhere else.", attrs: ["popover", "opens"] },
  { slug: "menu", title: "Menu", group: "Overlays", blurb: "A popover of actions, moved through with the arrow keys and a letter.", attrs: ["menu", "opens", "toggle"] },
  { slug: "tooltip", title: "Tooltip", group: "Overlays", blurb: "A hint for what the pointer or the keyboard is on.", attrs: ["tooltip", "shows"] },
  { slug: "toast", title: "Toast", group: "Overlays", blurb: "Messages that go after their time, read out by a screen reader.", attrs: ["toast", "closes"] },
  { slug: "accordion", title: "Accordion", group: "Disclosure and selection", blurb: "<details> sections: one open at a time, or any.", attrs: ["open"] },
  { slug: "tabs", title: "Tabs", group: "Disclosure and selection", blurb: "One panel shown at a time, chosen by its tab.", attrs: ["tab", "tabpanel"] },
  { slug: "toggle", title: "Toggle", group: "Disclosure and selection", blurb: "A button pressed or not: alone, in a group of one, or each its own.", attrs: ["toggle"] },
  { slug: "combobox", title: "Combobox", group: "Disclosure and selection", blurb: "An input whose arrow keys move through a list of options.", attrs: ["combobox", "option"] },
  { slug: "listbox", title: "Listbox", group: "Disclosure and selection", blurb: "A list to choose from: in the page, or a select in a popover under its button.", attrs: ["listbox", "option"] },
  { slug: "toolbar", title: "Toolbar", group: "Disclosure and selection", blurb: "Controls that are one stop in the Tab order, the arrow keys between them.", attrs: ['role="toolbar"'] },
  { slug: "platform", title: "The platform's own", group: "Without fk", blurb: "A checkbox, a switch, radios, a select, a slider: HTML already has them.", attrs: [] },
];

export const GROUPS = [...new Set(COMPONENTS.map((c) => c.group))];
