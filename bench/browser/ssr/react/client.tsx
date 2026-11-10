/** @jsxImportSource react */
// React in the browser: hydrateRoot over the server's markup, done when it commits.
import { useLayoutEffect } from "react";
import { hydrateRoot } from "react-dom/client";
import { finish, props, startAsync } from "../client-shared";
import { App } from "./page";

const Done = () => {
  useLayoutEffect(finish, []);
  return <App {...props} />;
};

startAsync(() => hydrateRoot(document.getElementById("main")!, <Done />));
