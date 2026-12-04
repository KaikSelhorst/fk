// A heading's id from its text: "Return or throw" → "return-or-throw" (the guides' layout gives each
// heading one, and the search index links to them).
export const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
