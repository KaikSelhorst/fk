// Markdown imported as text (`import text from "./x.md" with { type: "text" }`): Bun's loader
// gives the file's contents (see routes/llms-small.txt.ts)
declare module "*.md" {
  const text: string;
  export default text;
}
