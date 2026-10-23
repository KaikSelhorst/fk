// Identical data generator for every framework (seeded random).
const A = ["pretty","large","big","small","tall","short","long","handsome","plain","quaint","clean","elegant","easy","angry","crazy","helpful","mushy","odd","unsightly","adorable","important","inexpensive","cheap","expensive","fancy"];
const C = ["red","yellow","blue","green","pink","brown","purple","brown","white","black","orange"];
const N = ["table","chair","house","bbq","desk","car","pony","cookie","sandwich","burger","pizza","mouse","keyboard"];

let seed = 1;
const rand = (max: number) => {
  seed = (seed * 16807) % 2147483647;
  return seed % max;
};

let nextId = 1;
export function buildLabels(count: number): { id: number; label: string }[] {
  const out = new Array(count);
  for (let i = 0; i < count; i++) out[i] = { id: nextId++, label: `${A[rand(A.length)]} ${C[rand(C.length)]} ${N[rand(N.length)]}` };
  return out;
}
