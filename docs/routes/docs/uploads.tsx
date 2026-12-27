// /docs/uploads: the File uploads guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "File uploads in fk: a server function takes File objects in its arguments or in a form, with their name, type and bytes.";

export default () => <GuidePage slug="uploads" description={description} Page={Uploads} />;

const Uploads = () => (
  <>
    <h1>File uploads</h1>
    <p>
      A <a href="/docs/server-functions">server function</a> takes files as it takes anything else: in its arguments, or in a form. The
      function gets a <code>File</code>, with its name, its type and its bytes.
    </p>
    <h2>In a call</h2>
    <p>
      A <code>File</code> or a <code>Blob</code> can be anywhere in a call's arguments. fk sends it as it is, beside the JSON, and the
      function finds it in the same place. A schema checks it like any other field.
    </p>
    <Code title="lib/profile.ts">{`
      import { locals, server } from "fk/routes";
      import { z } from "zod";

      const Profile = z.object({ name: z.string(), avatar: z.instanceof(File) });

      export const saveProfile = server(Profile, async ({ name, avatar }) => {
        // the file's bytes, as they came
        await Bun.write(\`avatars/\${locals().user!.id}.png\`, avatar);
        return { name, size: avatar.size };
      });
    `}</Code>
    <Code title="routes/profile.tsx">{`
      import { saveProfile } from "../lib/profile";

      export default () => {
        const send = async (e: SubmitEvent) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget as HTMLFormElement);
          await saveProfile({ name: String(form.get("name")), avatar: form.get("avatar") as File });
        };
        return (
          <form onSubmit={send}>
            <input name="name" />
            <input name="avatar" type="file" accept="image/*" />
            <button>Save</button>
          </form>
        );
      };
    `}</Code>
    <h2>In a form</h2>
    <p>
      A form the browser posts itself needs <code>enctype="multipart/form-data"</code>. Without it, the browser sends the file's name and
      not its bytes. <code>fk dev</code> and <code>fk build</code> warn about a form like that.
    </p>
    <Code title="routes/profile.tsx">{`
      <form method="post" action={saveProfile.url} enctype="multipart/form-data">
        <input name="name" />
        <input name="avatar" type="file" />
        <button>Save</button>
      </form>
    `}</Code>
    <h2>The size limit</h2>
    <p>
      A call's body is 10 MB at most: its arguments, its form and its files together, every byte sent (a part's headers too). <code>maxSize</code> sets another limit, in bytes.
      A larger body is refused with a 413 as it arrives, before the function runs, and the message names the function and the option.
      Bun's server takes 128 MB at most; a Cloudflare Worker, 100 MB on its Free and Pro plans, the files held in its 128 MB of memory
      (it has no disk).
    </p>
    <Code title="lib/videos.ts">{`
      export const upload = server(
        async (video: File) => {
          const id = crypto.randomUUID(); // a name of the app's own: the file's is what the client wrote
          await Bun.write(\`videos/\${id}.mp4\`, video);
          return id;
        },
        { maxSize: 100 * 1024 * 1024 }, // 100 MB
      );
    `}</Code>
    <p>
      A file's <code>name</code> and <code>type</code> are what the client sent, whoever it is. fk keeps the name's last part
      (<code>../server.js</code> is <code>server.js</code>, never a path), but one upload can still take another's name, or say it is an
      image and be a page. Write it under a name of the app's own, with an extension it chose.
    </p>
    <p>
      The body is read as it arrives. A file over 1 MB goes to a temporary file, never whole in memory: a 100 MB upload takes about 27 MB of
      the server's memory. The function gets a <code>File</code> either way. The temporary file is deleted once the call has answered, so
      write it somewhere to keep it (<code>Bun.write</code>, as above).
    </p>
    <h2>Its progress</h2>
    <p>
      <code>progress(fn)</code> is how much of a call's body has gone up, as a signal: <code>{"{ loaded, total }"}</code> in bytes while
      it uploads, and <code>undefined</code> before and after.
    </p>
    <Code title="routes/videos.tsx">{`
      import { progress } from "fk/routes";
      import { upload } from "../lib/videos";

      export default () => {
        const up = progress(upload);
        return (
          <>
            <input type="file" onChange={(e) => upload(e.currentTarget.files![0]!)} />
            {up.value && <progress value={up.value.loaded} max={up.value.total} />}
          </>
        );
      };
    `}</Code>
    <p>
      <code>fetch</code> reports nothing about an upload, so fk sends the calls of a function a page watches with{" "}
      <code>XMLHttpRequest</code>. That code is only in the pages that call <code>progress()</code>.
    </p>
  </>
);
