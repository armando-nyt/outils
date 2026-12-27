// @vitest-environment jsdom
import { html, onCleanup, replace } from "chico";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/ui/app.js";
import { LazyView } from "../src/ui/lazy-view.js";
import { createRouter } from "../src/ui/router.js";
import type { View } from "../src/ui/view.js";

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(() => {
  replace(host);
  host.remove();
  window.history.replaceState(null, "", "/");
});

/** A view to load, and a load that ends when the test says so. */
function setUp() {
  const cleanUp = vi.fn();
  const render = vi.fn();
  const create = vi.fn((): View => {
    const node = html.div(html.input({ "data-main-field": "" }));
    onCleanup(node, cleanUp);
    return { node, render };
  });
  const loading = { resolve: (_: () => View) => {}, reject: (_: Error) => {} };
  const view = LazyView(
    () =>
      new Promise((resolve, reject) => {
        loading.resolve = resolve;
        loading.reject = reject;
      }),
  );
  replace(host, view.node);
  return { cleanUp, create, loading, render, view };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("says it is loading, then shows the view ready to type in", async () => {
  const { cleanUp, create, loading, render, view } = setUp();
  expect(host.querySelector("[role=status]")?.textContent).toBe("Loading…");
  view.render();
  loading.resolve(create);
  await settle();
  expect(host.textContent).toBe("");
  expect(document.activeElement).toBe(host.querySelector("input"));
  view.render();
  expect(render).toHaveBeenCalledTimes(1);
  replace(host);
  expect(cleanUp).toHaveBeenCalledTimes(1);
});

test("does not take the focus back from a user who moved on", async () => {
  const other = html.button("Other");
  document.body.append(other);
  const { create, loading } = setUp();
  other.focus();
  loading.resolve(create);
  await settle();
  expect(host.querySelector("input")).not.toBeNull();
  expect(document.activeElement).toBe(other);
  other.remove();
});

test("a view that was left before it loaded is never made", async () => {
  const { create, loading } = setUp();
  replace(host);
  loading.resolve(create);
  await settle();
  expect(create).not.toHaveBeenCalled();
});

test("a failed load says so and offers to reload the page", async () => {
  const { loading } = setUp();
  loading.reject(new TypeError("Failed to fetch"));
  await settle();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("could not be loaded");
  expect(host.querySelector("button")?.textContent).toBe("Reload the page");
});

test("the app loads the YAML converter when it is opened", async () => {
  const router = createRouter();
  replace(host, App(router).node);
  router.navigate("yaml");
  await vi.waitFor(() => expect(host.querySelector("#yaml-yaml")).not.toBeNull());
  expect(document.activeElement).toBe(host.querySelector("#yaml-yaml"));
  router.destroy();
});
