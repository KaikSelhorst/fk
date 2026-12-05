// /docs/reactivity: the Reactivity guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { SignalFlow } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Signals, memos and effects in fk: read .value in JSX and only that text, attribute or branch updates when the value changes.";

export default () => <GuidePage slug="reactivity" description={description} Page={Reactivity} />;

const Reactivity = () => (
  <>
    <h1>Reactivity</h1>
    <p>
      A <b>signal</b> holds a value; reading <code>.value</code> inside JSX, a memo or an effect subscribes to it, writing it updates what
      read it. A <b>memo</b> is a value computed from signals, recomputed only when they change and only if something reads it.
    </p>
    <Code>{`
      import { effect, memo, signal } from "fk";

      const first = signal("Ada");
      const last = signal("Lovelace");
      const full = memo(() => \`\${first.value} \${last.value}\`);

      effect(() => console.log(full.value)); // "Ada Lovelace"
      first.value = "Augusta";                // "Augusta Lovelace"
    `}</Code>
    <SignalFlow />
    <h2>In JSX</h2>
    <p>
      Every expression in JSX is live: a text, an attribute, a class, or a whole branch. The component itself runs once; only what an
      expression reads makes it run again, and only that expression.
    </p>
    <Code title="Counter.tsx">{`
      import { signal } from "fk";

      export const Counter = () => {
        const count = signal(0);
        const on = signal(false);
        console.log("runs once");                        // not on every click
        return (
          <div class={on.value ? "card on" : "card"}>    {/* the class follows on */}
            <button onClick={() => count.value++}>{count.value}</button>
            {count.value > 9 ? <b>ten or more</b> : null} {/* a branch: built when it changes side */}
            <input type="checkbox" checked={on.value} onChange={() => (on.value = !on.value)} />
          </div>
        );
      };
    `}</Code>
    <h2>Signals</h2>
    <p>
      <code>.value</code> reads (and subscribes, inside a memo, an effect or JSX) and writes. <code>.peek()</code> reads without
      subscribing. A write of an equal value (<code>===</code>) changes nothing; <code>equals</code> says what equal means, and{" "}
      <code>false</code> makes every write count.
    </p>
    <Code>{`
      const user = signal({ id: 1, name: "Ada" }, { equals: (a, b) => a.id === b.id });
      user.value = { id: 1, name: "Ada" };   // the same id: nothing runs
      user.value = { id: 2, name: "Grace" }; // its readers run

      const tick = signal(0, { equals: false });
      tick.value = 0;                         // runs its readers, the value the same

      effect(() => console.log(user.peek().name)); // logs once: peek() does not subscribe
    `}</Code>
    <h2>Memos</h2>
    <p>
      A memo computes only when something reads it, and once per change of what it read: written to and read again, it computes once more;
      written to and not read, never.
    </p>
    <Code>{`
      const side = signal(2);
      const area = memo(() => side.value ** 2); // nothing computed yet

      area.value; // 4: computed
      area.value; // 4: the same, not computed again
      side.value = 3;
      side.value = 4; // nothing read it: still not computed
      area.value; // 16: computed once, for the last value
    `}</Code>
    <p>
      Its function gets the value it returned before, for a value that builds on the last one:{" "}
      <code>{"memo((prev = 0) => prev + clicks.value)"}</code>.
    </p>
    <h2>Effects</h2>
    <p>
      An effect runs at once, then after each change of what it read, synchronously with the write (inside a <code>batch</code>, once at
      its end). It gets what it returned the time before, cleans up with <code>onCleanup</code> before each run, and the function{" "}
      <code>effect()</code> returns stops it. On the server, effects do not run: a page is written once.
    </p>
    <Code>{`
      const room = signal("lobby");

      const stop = effect((previous?: string) => {
        const socket = new WebSocket(\`/chat/\${room.value}/socket\`);
        onCleanup(() => socket.close()); // before the next run, and when stopped
        if (previous) console.log(\`left \${previous}\`);
        return room.value;               // the next run's previous
      });

      room.value = "games"; // closes the lobby's socket, opens the games' one: "left lobby"
      stop();               // closes it; writes to room no longer run it
    `}</Code>
    <p>
      An effect made in a component stops with it: <code>stop()</code> is for one made elsewhere, or stopped earlier.
    </p>
    <h2>Batching</h2>
    <p>
      Each write runs its readers at once. <code>batch()</code> groups writes: the readers run once, at its end, seeing all of them. An
      event handler (<code>onClick</code>, <code>onInput</code>…) is already a batch.
    </p>
    <Code>{`
      const first = signal("Ada"), last = signal("Lovelace");
      effect(() => console.log(\`\${first.value} \${last.value}\`));

      first.value = "Grace"; last.value = "Hopper"; // logs "Grace Lovelace", then "Grace Hopper"
      batch(() => {
        first.value = "Alan";
        last.value = "Turing";
      });                                           // logs "Alan Turing" once
    `}</Code>
    <h2>Reading without subscribing</h2>
    <p>
      <code>untrack(fn)</code> runs <code>fn</code> without subscribing to what it reads: a computation that depends on one signal and only
      looks at another. For a single signal, <code>.peek()</code> does the same.
    </p>
    <Code>{`
      const query = signal("");
      const page = signal(1);

      effect(() => {
        // a new query searches again; a page change alone does not
        search(query.value, untrack(() => page.value));
      });
    `}</Code>
    <h2>Selecting one of many</h2>
    <p>
      In a list where one row is selected, each row reading <code>{"selected.value === row.id"}</code> runs again on every selection: a
      thousand rows, a thousand runs. <code>selector(selected)</code> gives a function whose readers for a key run only when that key
      becomes, or stops being, the selected one: two rows.
    </p>
    <Code>{`
      const selected = signal(1);
      const isSelected = selector(selected);

      <For each={rows.value}>
        {(row) => <tr class={isSelected(row.id) ? "selected" : ""} onClick={() => (selected.value = row.id)}>…</tr>}
      </For>
      // selected 1 → 2: row 1 and row 2 update, the other 998 do not run
    `}</Code>
    <h2>Owners: what stops with what</h2>
    <p>
      What a component creates (its effects, memos, <code>onCleanup</code>s) belongs to it and stops with it. <code>root(fn)</code> makes an
      owner of its own, stopped by the <code>dispose</code> it gives <code>fn</code>: for something that lives outside any component.
    </p>
    <Code>{`
      const dispose = root((dispose) => {
        effect(() => document.title = \`\${unread.value} unread\`);
        onCleanup(() => console.log("stopped"));
        return dispose;
      });
      dispose(); // "stopped": its effect no longer runs
    `}</Code>
    <p>
      After an <code>await</code> the owner is gone (the code runs later, outside the component). <code>owner()</code> keeps it, and{" "}
      <code>withOwner(owner, fn)</code> runs code under it: what that code creates stops with the component and sees its context.
    </p>
    <Code>{`
      const Live = () => {
        const mine = owner();
        onMount(async () => {
          const feed = await connect();
          withOwner(mine, () => {
            onCleanup(() => feed.close()); // closed when Live goes, though made after the await
          });
        });
        return <p>…</p>;
      };
    `}</Code>
    <h2>At a glance</h2>
    <table>
      <thead>
        <tr>
          <th>API</th>
          <th>What it is</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>signal(v)</code>
          </td>
          <td>a value; <code>.value</code> reads and writes, <code>.peek()</code> reads without subscribing</td>
        </tr>
        <tr>
          <td>
            <code>memo(fn)</code>
          </td>
          <td>a derived value, lazy and cached</td>
        </tr>
        <tr>
          <td>
            <code>effect(fn)</code>
          </td>
          <td>runs now and after each change of what it read (not on the server)</td>
        </tr>
        <tr>
          <td>
            <code>selector(source)</code>
          </td>
          <td>one subscription per key: selecting a row updates two rows, not all of them</td>
        </tr>
        <tr>
          <td>
            <code>batch</code>, <code>untrack</code>, <code>onCleanup</code>
          </td>
          <td>group writes, read without subscribing, run when the owner is disposed</td>
        </tr>
        <tr>
          <td>
            <code>root(fn)</code>
          </td>
          <td>an owner of its own for what <code>fn</code> creates, disposed by the function it is given</td>
        </tr>
        <tr>
          <td>
            <code>owner()</code>, <code>withOwner(owner, fn)</code>
          </td>
          <td>keep the current owner and run code under it later (after an <code>await</code>): what it creates is disposed with it and sees its context</td>
        </tr>
      </tbody>
    </table>
  </>
);
