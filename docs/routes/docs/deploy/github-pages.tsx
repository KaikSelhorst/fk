// /docs/deploy/github-pages: deploying a static build to GitHub Pages (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk static site to GitHub Pages with a GitHub Actions workflow and the repository's name as its base.";

export default () => <GuidePage slug="deploy/github-pages" description={description} Page={GitHubPages} />;

const GitHubPages = () => (
  <>
    <h1>GitHub Pages</h1>
    <p>
      A project's site is served under its repository's name (<code>https://user.github.io/repo/</code>), so the build takes{" "}
      <code>--base /repo/</code>: the path every absolute URL the app writes gets, including the ones written by hand (see{" "}
      <a href="/docs/deploy/static#the-base">The base</a>). In the repository's settings, under Pages, set the source to GitHub Actions; this workflow then
      publishes each push to <code>main</code>.
    </p>
    <Code title=".github/workflows/pages.yml">{`
      name: Pages
      on:
        push:
          branches: [main]
      permissions:
        contents: read
        pages: write
        id-token: write
      jobs:
        deploy:
          runs-on: ubuntu-latest
          environment: github-pages
          steps:
            - uses: actions/checkout@v4
            - uses: oven-sh/setup-bun@v2
            - run: bun install --frozen-lockfile
            - run: bunx fk build --static --base /\${{ github.event.repository.name }}/
            - uses: actions/upload-pages-artifact@v3
              with:
                path: dist
            - uses: actions/deploy-pages@v4
    `}</Code>
  </>
);
