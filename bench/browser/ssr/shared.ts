// The page every framework renders on the server (see ../ssr.ts): a header and
// a table of rows, each a Row component (id, a link with the label, a button),
// the selected one with a class.
export interface Row {
  id: number;
  label: string;
}
export interface PageProps {
  title: string;
  rows: Row[];
  selected: number;
}
