// Idiomatic Vue: vue-router with createWebHistory.
import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import Home from "./Home.vue";
import About from "./About.vue";
import Users from "./Users.vue";
import UserList from "./UserList.vue";
import User from "./User.vue";

const router = createRouter({
  history: createWebHistory("/vue/"),
  routes: [
    { path: "/", component: Home },
    { path: "/about", component: About },
    { path: "/users", component: Users, children: [{ path: "", component: UserList }, { path: ":id", component: User }] },
  ],
});
(window as any).app = { go: (path: string) => router.push(path) };
createApp(App).use(router).mount("#main");
