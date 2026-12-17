import "./styles/main.css";
import "./styles/cron.css";
import "./styles/jwt.css";
import { dom } from "chico";
import { App } from "./ui/app.js";
import { createRouter } from "./ui/router.js";

const root = document.querySelector("#app");
if (!root) {
  throw new Error("Missing #app mount point");
}

const router = createRouter();
dom.mount(root, App(router));
