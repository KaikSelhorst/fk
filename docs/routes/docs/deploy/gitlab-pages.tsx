// /docs/deploy/gitlab-pages: deploying a static build to GitLab Pages (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk static site to GitLab Pages with a .gitlab-ci.yml pages job and the project's name as its base.";

export default () => <GuidePage slug="deploy/gitlab-pages" description={description} Page={GitLabPages} />;

const GitLabPages = () => (
  <>
    <h1>GitLab Pages</h1>
    <p>
      A project's site is served at <code>https://user.gitlab.io/repo/</code>, so the build takes the project's name as its base.
      GitLab publishes the folder its <code>pages</code> job names (<code>dist</code>: an app's <code>public/</code> is its own), serves <code>docs/x.html</code> at{" "}
      <code>/docs/x</code>, and answers any other path with <code>404.html</code>.
    </p>
    <Code title=".gitlab-ci.yml">{`
      pages:
        image: oven/bun:1.5
        script:
          - bun install --frozen-lockfile
          - bunx fk build --static --base /$CI_PROJECT_NAME/
        pages:
          publish: dist
        artifacts:
          paths: [dist]
        rules:
          - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
    `}</Code>
  </>
);
