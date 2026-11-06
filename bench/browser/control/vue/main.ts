import { createApp } from "vue";
import App from "./App.vue";
import { portalTarget } from "../shared";
portalTarget();
createApp(App).mount("#main");
