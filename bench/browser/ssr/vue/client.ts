// Vue in the browser: createSSRApp(...).mount() over the server's markup.
import { createSSRApp } from "vue";
import { props, start } from "../client-shared";
import App from "./App.vue";

start(() => createSSRApp(App, props as any).mount("#main"));
