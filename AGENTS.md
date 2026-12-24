# Engineering Guidelines

Enduring conventions for contributors and coding agents working in `outils`.

## Architecture & Separation of Concerns

- Keep utility domain logic (`src/cidr/`, future utility modules) completely independent of Chico, the DOM, and browser APIs.
- Prefer deep modules with small, stable public facades over thin technical layers or speculative abstractions.
- Use Chico (`src/ui/`) for presentation, not domain calculations.
- Keep colours, fonts and shape in `src/styles/theme.css`; the other stylesheets use only its variables, so the look can be swapped.

## Dependencies & Platform

- Keep runtime dependencies minimal (`chico` only unless there is a clear, justified need).
- Prefer native browser APIs, HTML, and CSS over frameworks or helper libraries.
- Pin `chico` to an explicit git tag in `package.json` and commit `package-lock.json`.
- Do not modify the `chico` repository without explicit approval; record real-world friction in [`CHICO_FEEDBACK.md`](./CHICO_FEEDBACK.md).

## Testing

- Test observable behavior rather than implementation details.
- Prefer testing pure functions directly over mocking.
- Combine conventional unit tests (known examples, boundary conditions, validation errors) with property-based tests (`fast-check`) for mathematical invariants.

## Privacy & Security

- Never transmit user inputs over the network or persist them by default.
- Never load external scripts, fonts, stylesheets, or analytics.
- Never commit secrets, private hostnames/IPs, internal network topology, or deployment credentials to this public repository.

## Commands

- `npm run typecheck`
- `npm test`
- `npm run check`
- `npm run build`
