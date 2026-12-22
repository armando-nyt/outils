# Chico Feedback

Practical observations from building `outils` v0.1.0 (IPv4 CIDR calculator) with `chico` `v0.1.0` (`84c424f`).

Each entry is grounded in an actual use case encountered during implementation.

> **Update for chico v0.2:** the entries below are kept as written for v0.1. v0.2 resolves #1 (`onCleanup` is exported) and #4 (props and events are typed per element, and `aria-*` accepts booleans). #2, #3 and #6 no longer apply because v0.2 has no signals, effects or reactive props; `outils` now guards its own field writes to keep the caret in place. #5 still describes how chico is installed.

---

## 1. No public `onCleanup` hook for imperative resources owned by a view

- **Application use case:** `CidrCalculator()` uses a `setTimeout` timer to reset the `"Copied"` button label after 1.8 seconds. If the calculator view is unmounted while a timer is pending, that timer should be cleared alongside Chico's internal reactive subscriptions and event listeners.
- **Existing approach:** Chico tracks per-node cleanup callbacks internally via `onCleanup(node, callback)` in `src/dom/cleanup.ts`, but does not export `onCleanup` from the public API (`chico` or `chico/dom`). As a result, the view cannot attach its timer teardown to `dom.unmount()`.
- **Friction / limitation:** Any view that owns an imperative browser resource (timers, `ResizeObserver`, `AbortController`, custom listeners on `window`) must either leak the pending callback until it fires or manage a separate manual teardown function outside `dom.unmount()`.
- **Native DOM alternative:** Native DOM has no built-in node-unmount lifecycle callback (outside Custom Elements' `disconnectedCallback`).
- **Proposed library improvement:** Export `onCleanup(node, cleanup)` from `chico/dom` (and root `chico`), since the `WeakMap<Node, Cleanup[]>` mechanism already exists internally.
- **Trade-offs:** Minimal API surface addition (one function already written and tested internally); gives users a clean escape hatch for browser APIs without introducing a component lifecycle model.

---

## 2. Synchronizing text `<input>` elements without cursor jumps

- **Application use case:** The IPv4 address and prefix `<input>` elements are both editable by typing and updated programmatically (e.g., when pasting `10.0.0.1/22` into the IP field, dragging the prefix slider, or clicking a `/24` preset button).
- **Existing approach:** Kept the text inputs uncontrolled on creation (`value: ipInput.get()`) and updated `prefixNumberField.value = next` imperatively in event handlers, instead of passing `{ value: ipInput }` reactively.
- **Friction / limitation:** In Chico's `bindProp`, reactive `value` writes `(node as any).value = nextValue` unconditionally on every notification. When a user types in the middle of an input and the `oninput` handler updates the same signal, reassigning `input.value` is redundant and can reset caret selection in browsers unless guarded by `node.value !== nextValue`.
- **Native DOM alternative:** Imperative assignment on `HTMLInputElement.value` works cleanly and is explicit, though it requires keeping references to the input elements in scope.
- **Proposed library improvement:** In `bindProp`, consider skipping property assignment when `(node as any)[name] === nextValue` (particularly for `value` on form controls).
- **Trade-offs:** Checking current property equality before writing is a tiny change and avoids unnecessary DOM writes and caret resets; edge cases around custom getters/setters on exotic elements would need care.

---

## 3. No `batch()` when updating multiple related signals together

- **Application use case:** Pasting `10.0.0.1/22` into the IPv4 input updates both `ipInput` and `prefixInput`. Both feed into `calculation`.
- **Existing approach:** Calling `ipInput.set(nextIp)` followed by `prefixInput.set(nextPrefix)`.
- **Friction / limitation:** `calculation` and downstream DOM bindings are notified twice synchronously — once with the intermediate state (`10.0.0.1` + old prefix) and immediately again with the final state (`10.0.0.1` + `22`). For CIDR math this is imperceptible, so it was not worth complicating the state model, though it would matter for heavier computations or side effects.
- **Native DOM alternative:** Not applicable (this is a reactivity scheduling concern); an application-level alternative is combining both fields into a single object signal, at the cost of coarser reactivity.
- **Proposed library improvement:** Wait until a real performance or correctness issue arises before adding `batch()`. Worth monitoring as more utilities are added to `outils`.
- **Trade-offs:** Adding `batch()` increases reactive core complexity; deferring it keeps Chico small and easy to read.

---

## 4. `ElementProps` typing for events and HTML attributes

- **Application use case:** Wiring `oninput`, `onclick`, `inputMode`, `spellcheck`, and `aria-*` attributes across `html.input`, `html.button`, and `html.label`.
- **Existing approach:** Explicitly typing `(event: Event)` and casting `event.currentTarget as HTMLInputElement` in handlers; passing string `"true"` / `"false"` for `aria-invalid` and `aria-pressed` (since boolean `false` removes the attribute in `bindProp`).
- **Friction / limitation:** Because `ElementProps` is `Record<string, unknown> & { style?: StyleProps }`, TypeScript cannot catch typos in prop names (e.g., `classname` vs `className` or `for` vs `htmlFor`) or infer event types on `oninput` / `onclick`.
- **Native DOM alternative:** Attaching listeners with `input.addEventListener("input", ...)` gives typed events, though it forfeits Chico's automatic `onCleanup` listener removal.
- **Proposed library improvement:** Worth exploring lightweight per-tag prop/event typing in TypeScript if it can be done without bloating Chico's type complexity or breaking custom attributes (`data-*`, `aria-*`).
- **Trade-offs:** Rich DOM prop types in TypeScript are notoriously tricky to keep simple and permissive enough for `MaybeReactive<T>` and custom attributes. Keeping `ElementProps` simple may remain the right trade-off for a small library.

---

## 5. Git dependency distribution (`github:armando-nyt/chico#v0.1.0`)

- **Application use case:** Consuming Chico pinned to `v0.1.0` without npm publication.
- **Existing approach:** `"chico": "github:armando-nyt/chico#v0.1.0"` in `package.json` with `package-lock.json` committed.
- **Observation:** Worked smoothly on the first try with `npm install`. Chico's `prepare` script built `dist/` automatically, TypeScript resolved the package exports and `.d.ts` files cleanly, and Vite bundled it without extra configuration.
- **Note for CI/Docker:** The build stage requires `git` to be installed so `npm ci` can fetch the tag; the final static runtime container has no dependency on `git` or `node`.

---

## 6. Creating reactive DOM inside `effect()` leaks inner reads into the outer observer (no `untrack()`)

- **Application use case:** In `JsonInspector()`, when the user edits or pastes new JSON, the entire parsed tree structure changes, so we unmount the old tree DOM and mount the newly built tree inside a static `treeHost` container.
- **Existing approach:** Initially mounted `renderJsonNode(result.tree, true)` inside `effect(() => { const result = parsed.get(); ... })`. Switched to calling `syncTree()` directly and subscribing via `parsed.subscribe(syncTree)`.
- **Friction / limitation:** While an `effect()` runs, Chico's module-level `activeObserver` is set to that effect. Calling `html.*` / `Text()` / `When()` synchronously inside the effect invokes `read()` on every inner reactive prop and binding (such as per-node `isCollapsed` and `isMasked` computeds), causing the outer `effect()` to accidentally subscribe to `collapsedPaths` and `maskedPaths`. Toggling collapse on a single node then triggered the outer `effect()` to tear down and rebuild the entire JSON tree DOM! Using `parsed.subscribe(syncTree)` avoids this because subscribers run outside `withObserver`, though `When(condition, render)` itself could face a similar trap if `render()` synchronously reads a signal while `When`'s internal `effect` is running.
- **Native DOM alternative:** Using `readable.subscribe(...)` directly instead of `effect(...)` works cleanly when there is a single explicit reactive source, though it still lacks a public `onCleanup` hook to unsubscribe on unmount.
- **Proposed library improvement:**
  1. Export an `untrack(fn)` helper from `chico/reactive` (temporarily sets `activeObserver = null` via `withObserver`), and/or wrap `When`'s `render()` call and `bindProp`'s initial `read()` in `untrack` so constructing child DOM never leaks subscriptions into an enclosing `effect`.
  2. Export `onCleanup(node, cleanup)` from `chico/dom` (also noted in #1) so `subscribe()` and timers can be tied cleanly to `dom.unmount()`.
- **Trade-offs:** `untrack` is ~5 lines of code using the existing `withObserver` mechanism and prevents a subtle, hard-to-diagnose class of accidental over-subscription bugs.
