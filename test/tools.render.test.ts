// @vitest-environment jsdom
import { replace } from "chico";
import { checkLeaks } from "chico/test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/ui/app.js";
import { CidrCalculator } from "../src/ui/cidr-calculator.js";
import { CronInterpreter } from "../src/ui/cron-interpreter.js";
import { Encoder } from "../src/ui/encoder.js";
import { HighlightedJson } from "../src/ui/highlighted-json.js";
import { JwtInspector } from "../src/ui/jwt-inspector.js";
import { createRouter } from "../src/ui/router.js";
import { TextDiff } from "../src/ui/text-diff.js";
import type { View } from "../src/ui/view.js";
import { YamlConverter } from "../src/ui/yaml-converter.js";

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
  vi.unstubAllGlobals();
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
      "too few fields": () => type("#cron-expression-input", "1 2"),
      "edit a field": () => type("#cron-field-hour", "18"),
      "empty a field": () => type("#cron-field-hour", ""),
      "invalid field": () => type("#cron-field-hour", "x"),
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
    name: "TextDiff",
    create: TextDiff,
    actions: {
      "initial render": () => {},
      sample: () => click("Load sample"),
      "one side only": () => type("#diff-before", "a"),
      "same text": () => {
        type("#diff-before", "a");
        type("#diff-after", "a");
      },
      ignore: () => {
        click("Load sample");
        click("Ignore whitespace");
        click("Ignore case");
      },
      layout: () => {
        click("Load sample");
        click("One column");
      },
      unfold: () => {
        const lines = "same\n".repeat(30);
        type("#diff-before", `${lines}a`);
        type("#diff-after", `${lines}b`);
        click("Show 27 unchanged lines");
      },
      "too large": () => {
        type("#diff-before", "\n".repeat(50_001));
        type("#diff-after", "a");
      },
      clear: () => {
        click("Load sample");
        click("Clear");
      },
      copy: () => {
        click("Load sample");
        return copy("Copy patch");
      },
      "failed copy": () => {
        click("Load sample");
        return failCopy("Copy patch");
      },
    },
  },
  {
    name: "Encoder",
    create: Encoder,
    actions: {
      "initial render": () => {},
      sample: () => click("Load sample"),
      "decode text": () => type("#encode-encoded", "Zm9v"),
      "carriage returns": () => type("#encode-encoded", "YQ0KYg=="),
      "decode bytes": () => type("#encode-encoded", "//4="),
      "leave bytes": () => {
        type("#encode-encoded", "//4=");
        type("#encode-plain", "a");
      },
      "change format": () => {
        type("#encode-encoded", "//4=");
        click("URL");
      },
      invalid: () => type("#encode-encoded", "a"),
      suggestion: () => type("#encode-encoded", "a%20b"),
      "take suggestion": () => {
        type("#encode-encoded", "a%20b");
        click("Read as URL");
      },
      "too large": () => type("#encode-plain", "a".repeat(1_000_001)),
      clear: () => {
        click("Load sample");
        click("Clear");
      },
      copy: () => {
        click("Load sample");
        return copy();
      },
      "failed copy": () => {
        click("Load sample");
        return failCopy();
      },
    },
  },
  {
    name: "YamlConverter",
    create: YamlConverter,
    actions: {
      "initial render": () => {},
      sample: () => click("Load sample"),
      "convert JSON": () => type("#yaml-json", '{"a":1,"a":2}'),
      "invalid YAML": () => type("#yaml-yaml", "a: b: c"),
      "invalid JSON": () => type("#yaml-json", "{"),
      recover: () => {
        type("#yaml-yaml", "a: b: c");
        type("#yaml-yaml", "a: b");
      },
      "too large": () => type("#yaml-yaml", "a".repeat(500_001)),
      clear: () => {
        click("Load sample");
        click("Clear");
      },
      copy: () => {
        click("Load sample");
        return copy();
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
      ["outils", "CIDR", "YAML", "Encode", "Diff", "JSON", "Cron", "JWT"].map((label) => [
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

/** Moving focus or the selection makes jsdom queue events on 0 ms timers of its own. */
function letJsdomFinish(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("unmounting leaks nothing", () => {
  test.each(cases.filter(({ name }) => name !== "App"))("$name: $action", async (options) => {
    const leaks = checkLeaks();
    try {
      replace(host, options.create().node);
      await options.act();
      replace(host);
      await letJsdomFinish();
    } finally {
      leaks.assertClean();
    }
  });

  test("App: visiting every tool, then destroying the router", async () => {
    const leaks = checkLeaks();
    const router = createRouter();
    replace(host, App(router).node);
    router.navigate("cidr");
    await copy();
    for (const page of ["json", "cron", "home", "diff", "encode", "yaml", "jwt", "cidr"] as const)
      router.navigate(page);
    replace(host);
    router.destroy();
    await letJsdomFinish();
    leaks.assertClean();
  });
});

test("choosing the current tool again keeps its view and what was typed", () => {
  const router = createRouter();
  replace(host, App(router).node);
  router.navigate("cidr");
  type("#ipv4-input", "10.9.8.7");
  const field = host.querySelector("#ipv4-input");
  click("CIDR");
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
  // How many fields each tool marks on one render. Cron has five and the whole expression.
  const writesPerRender = { cidr: 2, json: 1, cron: 6, jwt: 1 };
  const router = createRouter();
  expect(countRenders(() => replace(host, App(router).node))).toBe(0);
  for (const id of ["json", "cron", "jwt", "cidr"] as const) {
    expect(countRenders(() => router.navigate(id))).toBe(writesPerRender[id]);
    expect(countRenders(() => router.navigate(id))).toBe(0);
  }
  router.destroy();
});

test("the menu follows the current tool, and stops watching its size when it goes away", () => {
  const observer = { observe: vi.fn(), disconnect: vi.fn() };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = observer.observe;
      disconnect = observer.disconnect;
    },
  );
  const router = createRouter();
  replace(host, App(router).node);
  const nav = host.querySelector(".tool-nav") as HTMLElement;
  expect(observer.observe).toHaveBeenCalledWith(nav);
  // jsdom has no layout, so give the last tool a place to the right of the menu.
  const last = nav.lastElementChild as HTMLElement;
  last.getBoundingClientRect = () => new DOMRect(200, 0, 40, 20);
  router.navigate("cidr");
  expect(nav.scrollLeft).toBe(220);
  replace(host);
  expect(observer.disconnect).toHaveBeenCalled();
  router.destroy();
});

test("the home page links to every tool and opens it ready to type in", () => {
  const router = createRouter();
  replace(host, App(router).node);
  const links = [...host.querySelectorAll<HTMLAnchorElement>(".home-tool")];
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/jwt",
    "/cron",
    "/json",
    "/yaml",
    "/diff",
    "/encode",
    "/cidr",
  ]);
  links[6]?.click();
  expect(window.location.pathname).toBe("/cidr");
  expect(document.activeElement).toBe(host.querySelector("#ipv4-input"));

  click("outils");
  expect(window.location.pathname).toBe("/");
  expect(document.title).toBe("outils");
  expect(host.querySelector("[aria-current]")).toBeNull();
  router.destroy();
});

test("HighlightedJson colours the text without changing it", () => {
  const text = JSON.stringify(
    { 'a "b": 1': "x: 2, true", "\\": [-1.5e-10, true, false, null, {}, ""], url: "http://a/" },
    null,
    2,
  );
  const node = HighlightedJson(text);
  expect(node.textContent).toBe(text);
  const found = (selector: string) =>
    [...node.querySelectorAll(selector)].map((el) => el.textContent);
  expect(found(".json-key")).toEqual(['"a \\"b\\": 1"', '"\\\\"', '"url"']);
  expect(found(".is-string")).toEqual(['"x: 2, true"', '""', '"http://a/"']);
  expect(found(".is-number")).toEqual(["-1.5e-10"]);
  expect(found(".is-boolean, .is-null")).toEqual(["true", "false", "null"]);
});
