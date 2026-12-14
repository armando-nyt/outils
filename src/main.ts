import "./styles/main.css";
import { dom } from "chico";
import { CidrCalculator } from "./ui/cidr-calculator.js";

const root = document.querySelector("#app");
if (!root) {
  throw new Error("Missing #app mount point");
}

dom.mount(root, CidrCalculator());
