// /docs/deploy/codeberg-pages: deploying a static build to Codeberg Pages (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk static site to Codeberg Pages: built with the repository's name as its base, pushed as the pages branch.";

export default () => <GuidePage slug="deploy/codeberg-pages" description={description} Page={CodebergPages} />;

const CodebergPages = () => (
  <>
    <h1>Codeberg Pages</h1>
    <p>
      Codeberg serves a repository's <code>pages</code> branch at <code>https://user.codeberg.page/repo/</code>, and its{" "}
      <code>404.html</code> for a path it does not have. Build with the repository's name as the base, and push <code>dist/</code> as that
      branch:
    </p>
    <Code title="terminal">{`
      $ bunx fk build --static --base /repo/
      $ git -C dist init -b pages && git -C dist add -A && git -C dist commit -m "site"
      $ git -C dist push --force https://codeberg.org/user/repo.git pages
    `}</Code>
    <p class="note">
      A page opened by its address (<code>/repo/docs/x</code>, not followed from a link) needs the host to serve <code>docs/x.html</code>{" "}
      there. Check that it does after the first push: fk's links work either way.
    </p>
  </>
);
