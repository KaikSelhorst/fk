import { createApp } from "vue";
import App from "./App.vue";
import { DURATION } from "../shared";

// TransitionGroup's classes, as Vue's guide writes them
const style = document.createElement("style");
style.textContent = `.fade-enter-active, .fade-leave-active { transition: opacity ${DURATION}ms ease; } .fade-enter-from, .fade-leave-to { opacity: 0; }`;
document.head.appendChild(style);
createApp(App).mount("#main");
