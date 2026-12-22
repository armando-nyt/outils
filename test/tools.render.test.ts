// @vitest-environment jsdom
import { replace } from "chico";
import { checkLeaks } from "chico/test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/ui/app.js";
import { CidrCalculator } from "../src/ui/cidr-calculator.js";
import { CronInterpreter } from "../src/ui/cron-interpreter.js";
import { JwtInspector } from "../src/ui/jwt-inspector.js";
import { createRouter } from "../src/ui/router.js";
import type { View } from "../src/ui/view.js";

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  window.history.replaceState(null, "", "/");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  replace(host);
  host.remove();
});

function type(selector: string, text: string): void {
  const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!field) throw new Error(`Missing ${selector}`);
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function click(label: string): void {
  const button = [...host.querySelectorAll<HTMLElement>("button, a")].find(
    (el) => el.textContent === label,
  );
  if (!button) throw new Error(`Missing button "${label}"`);
  button.click();
}

async function copy(label = "Copy"): Promise<void> {
  click(label);
  await vi.waitFor(() => expect(host.querySelector(".copy-btn.is-copied")).not.toBeNull());
}

async function failCopy(label = "Copy"): Promise<void> {
  vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error("denied"));
  click(label);
  await vi.waitFor(() => expect(host.querySelector(".copy-error-note")).not.toBeNull());
}

type Actions = Record<string, () => void | Promise<void>>;

const tools: Array<{ name: string; create: () => View; actions: Actions }> = [
  {
    name: "CidrCalculator",
    create: CidrCalculator,
    actions: {
      "initial render": () => {},
      "edit address": () => type("#ipv4-input", "10.1.2.3"),
      "invalid address": () => type("#ipv4-input", "999.1.1.1"),
      recover: () => {
        type("#ipv4-input", "nope");
        type("#ipv4-input", "10.0.0.1");
      },
      "empty prefix": () => type("#prefix-input", ""),
      slider: () => type("#prefix-slider", "12"),
      "preset /31": () => click("/31"),
      "leave /31": () => {
        click("/31");
        click("/24");
      },
      copy: () => copy(),
      "failed copy": () => failCopy(),
    },
  },
  {
    name: "CronInterpreter",
    create: CronInterpreter,
    actions: {
      "initial render": () => {},
      nickname: () => click("@weekly"),
      "leave nickname": () => {
        click("@weekly");
        click("Hourly");
      },
      "day restriction note": () => type("#cron-expression-input", "0 0 13 * 5"),
      "no upcoming runs": () => type("#cron-expression-input", "0 0 31 2 *"),
      invalid: () => type("#cron-expression-input", "99 * * * *"),
      recover: () => {
        type("#cron-expression-input", "bad");
        click("Daily");
      },
      utc: () => click("UTC"),
      copy: () => copy(),
      "copy runs": () => copy("Copy runs"),
      "failed copy": () => failCopy(),
    },
  },
  {
    name: "JwtInspector",
    create: JwtInspector,
    actions: {
      "initial render": () => {},
      sample: () => click("Load sample"),
      invalid: () => type("#jwt-input", "not-a-jwt"),
      recover: () => {
        type("#jwt-input", "not-a-jwt");
        click("Load sample");
      },
      clear: () => {
        click("Load sample");
        click("Clear");
      },
      copy: () => {
        click("Load sample");
        return copy("Copy hex");
      },
      "failed copy": () => {
        click("Load sample");
        return failCopy();
      },
    },
  },
  {
    name: "App",
    create: () => App(createRouter()),
    actions: Object.fromEntries(
      ["IPv4 CIDR", "JSON Inspector", "Cron Interpreter", "JWT Inspector"].map((label) => [
        label,
        () => click(label),
      ]),
    ),
  },
];

const cases = tools.flatMap(({ name, create, actions }) =>
  Object.entries(actions).map(([action, act]) => ({ name, action, create, act })),
);

describe("repeating render() changes nothing", () => {
  test.each(cases)("$name: $action", async ({ create, act }) => {
    const view = create();
    replace(host, view.node);
    await act();

    const controls = () => [...host.querySelectorAll<HTMLInputElement>("button, input, textarea")];
    const markup = host.innerHTML;
    const nodes = controls();
    const values = nodes.map((el) => [el.value, el.disabled]);
    view.render();

    expect(host.innerHTML).toBe(markup);
    expect(controls().length).toBe(nodes.length);
    expect(controls().every((el, index) => el === nodes[index])).toBe(true);
    expect(controls().map((el) => [el.value, el.disabled])).toEqual(values);
  });
});

describe("unmounting leaks nothing", () => {
  test.each(cases.filter(({ name }) => name !== "App"))("$name: $action", async (options) => {
    const leaks = checkLeaks();
    try {
      replace(host, options.create().node);
      await options.act();
      replace(host);
    } finally {
      leaks.assertClean();
    }
  });

  test("App: visiting every tool, then destroying the router", async () => {
    const leaks = checkLeaks();
    const router = createRouter();
    replace(host, App(router).node);
    await copy();
    for (const { id } of [{ id: "json" }, { id: "cron" }, { id: "jwt" }, { id: "cidr" }] as const) {
      router.navigate(id);
    }
    replace(host);
    router.destroy();
    leaks.assertClean();
  });
});

test("choosing the current tool again keeps its view and what was typed", () => {
  const router = createRouter();
  replace(host, App(router).node);
  type("#ipv4-input", "10.9.8.7");
  const field = host.querySelector("#ipv4-input");
  click("IPv4 CIDR");
  expect(host.querySelector("#ipv4-input")).toBe(field);
  expect(host.querySelector<HTMLInputElement>("#ipv4-input")?.value).toBe("10.9.8.7");
  router.destroy();
});

/** Counts renders by a write that each tool's render() makes exactly once. */
function countRenders(act: () => void): number {
  const setAttribute = vi.spyOn(Element.prototype, "setAttribute");
  act();
  const count = setAttribute.mock.calls.filter(([name]) => name === "aria-invalid").length;
  setAttribute.mockRestore();
  return count;
}

test("opening a tool renders it once, and choosing it again does not render it", () => {
  // The CIDR calculator marks two fields on each render; the others mark one.
  const writesPerRender = { cidr: 2, json: 1, cron: 1, jwt: 1 };
  const router = createRouter();
  expect(countRenders(() => replace(host, App(router).node))).toBe(writesPerRender.cidr);
  for (const id of ["json", "cron", "jwt", "cidr"] as const) {
    expect(countRenders(() => router.navigate(id))).toBe(writesPerRender[id]);
    expect(countRenders(() => router.navigate(id))).toBe(0);
  }
  router.destroy();
});
