/**
 * Whether the browser's copy is current: its If-None-Match names `tag`, as
 * HTTP reads it (a list of tags, compared weakly: W/"x" is "x"; or `*`).
 */
export function fresh(request: Request, tag: string): boolean {
  const asked = request.headers.get("if-none-match");
  if (asked === null) return false;
  if (asked.trim() === "*") return true;
  const bare = tag.startsWith("W/") ? tag.slice(2) : tag;
  for (const t of asked.split(",")) {
    const s = t.trim();
    if ((s.startsWith("W/") ? s.slice(2) : s) === bare) return true;
  }
  return false;
}
