// enter and leave on the server: the browser's, never an attribute, however they are given (#643)
import { Dynamic } from "fk";
import { fade } from "fk/animate";

const Card = (p: any) => <section class="card" {...p} />;
const Titled = ({ title, ...rest }: any) => <section data-t={title} {...rest} />;
const mine = (el: Element) => el.animate([], 100);

export const App = () => (
  <main>
    <section enter={fade} leave={fade}>a</section>
    <Card enter={fade} leave={fade}>b</Card>
    <Card leave={mine}>c</Card>
    <Titled title="t" leave={mine}>d</Titled>
    <Dynamic component="p" enter={mine} leave={fade}>e</Dynamic>
    <Card leave>f</Card>
    <Dynamic component="p" leave>g</Dynamic>
    <section {...{ leave: fade }}>h</section>
  </main>
);
