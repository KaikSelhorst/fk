// /components: fk's unstyled components, each live (pages/components.tsx). Written once by the build.
import { prerender } from "fk/routes";
import { Components } from "../pages/components";
import { Seo } from "../pages/seo";

export const paths = prerender();

export default () => (
  <main class="page-body">
    <Seo
      title="Components"
      description="fk's unstyled components: a dialog, popover, menu, tooltip, toast, accordion, tabs, toggle and combobox, as attributes tied to a signal."
      path="/components"
    />
    <Components />
  </main>
);
