import "./styles/theme.css";
import "./styles/main.css";
import "./styles/home.css";
import "./styles/cron.css";
import "./styles/jwt.css";
import "./styles/diff.css";
import "./styles/convert.css";
import "./styles/encode.css";
import "./styles/yaml.css";
import "./styles/lazy.css";
import { replace } from "chico";
import { App } from "./ui/app.js";
import { createRouter } from "./ui/router.js";
import { focusMainField } from "./ui/view.js";

const root = document.querySelector("#app");
if (!root) {
  throw new Error("Missing #app mount point");
}

const router = createRouter();
replace(root, App(router).node);
focusMainField(root);
