// A locale's messages written with escapes (fk messages export reads them as JavaScript does, #246).
import { plural } from "fk/i18n";
export const hello = (name: string) => `Oi, \` ${name}`;
export const greet = () => 'It\'s a line\nbreak\t\x41\u{1F600}';
export const items = (n: number) => plural(n, { one: `${n} item`, other: `${n} itens` });
