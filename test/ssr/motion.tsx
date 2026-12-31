// enter and leave on the server: the browser's, never an attribute, however they are given (#643)
import { Dynamic } from "fk";
import { fade } from "fk/animate";

const Card = (p: any) => <section class="card" {...p} />;
const Titled = ({ title, ...rest }: any) => <section data-t={title} {...rest} />;
/** A component's own enter and leave, with another meaning: classes, hours, what the pointer calls. */
const Transition = ({ enter, leave, children }: any) => <section class={enter + " " + leave}>{children}</section>;
const Fade = (p: any) => <Transition {...p} />;
export const Door = ({ enter, leave, ...rest }: any) => <p {...rest} onMouseEnter={() => enter()} onMouseLeave={() => leave()} />;
const Hall = (p: any) => <Door {...p} />;
export const Own = (p: { enter?: () => void; leave?: () => void; shift?: string }) => (
  <main>
    <Fade enter="fade-in" leave="fade-out">a</Fade>
    <Dynamic component={Transition} enter="fade-in" leave="fade-out">b</Dynamic>
    <Fade enter={p.shift ?? "9h"} leave="17h">c</Fade>
    <Fade {...{ title: p.shift }} enter="9h" leave="17h">d</Fade>
    <Door id="door" enter={p.enter} leave={p.leave}>e</Door>
    <Hall id="hall" enter={p.enter} leave={p.leave}>f</Hall>
    <Dynamic id="dynamic" component={Door} enter={p.enter} leave={p.leave}>g</Dynamic>
  </main>
);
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
