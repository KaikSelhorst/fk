// Fixtures for test/ssr.test.tsx: JSX of async functions, what waits written in it (#351).
const later = <T,>(v: T) => Promise.resolve(v);
const a = later(1);
const ab = later(2);
const n = { value: 3 };
const Card = (p: { x?: unknown; children?: any }) => (
  <>
    {p.x as any}
    {p.children}
  </>
);
export const prefix = async () => (
  <div>
    {await a}
    <Card x={await ab} />
  </div>
);
export const component = async () => (
  <Card x={await a}>
    {n.value}
    {await ab}
  </Card>
);
export const inside = async () => (
  <Card>
    {n.value}
    <p>{await a}</p>
  </Card>
);
export const own = async () => (
  <div>
    <Card x={await a}>{await Promise.all([4, 5].map(async (i) => <li>{await later(i)}</li>))}</Card>
  </div>
);
export const comment = async () => (
  <p
    title={
      `${await a}` // one
    }
  >
    {await ab}
  </p>
);
