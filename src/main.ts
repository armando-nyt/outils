import "./styles/main.css";
import "./styles/cron.css";
import "./styles/jwt.css";
import { replace } from "chico";
import { App } from "./ui/app.js";
import { createRouter } from "./ui/router.js";

const root = document.querySelector("#app");
if (!root) {
  throw new Error("Missing #app mount point");
}

const router = createRouter();
replace(root, App(router).node);
