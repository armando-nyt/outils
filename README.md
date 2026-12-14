# outils

A lightweight, privacy-first collection of self-hosted developer utilities.

## Utilities

- **IPv4 CIDR Calculator** (`v0.1.0`): Reactive IPv4 subnet calculations for `/0`–`/32` (including `/31` point-to-point and `/32` host route semantics), input validation, one-click copying, and a 32-bit network/host bit breakdown.

## Privacy

All calculations run locally in your browser:

- User inputs are never transmitted to a server.
- No analytics, telemetry, external scripts, or externally hosted fonts.
- No accounts, database, or persistent storage of user inputs.
- Zero third-party runtime services.

Client-side execution reduces data exposure, though it does not replace auditing the code or securing the browser and hosting environment.

## Development

Requires Node.js 22+ and `git` (for resolving the pinned `chico` git dependency).

```sh
npm install
npm run dev
```

### Scripts

- `npm run dev` — start the local Vite dev server on `http://127.0.0.1:5173`
- `npm run build` — build static production assets into `dist/`
- `npm run preview` — preview the production build locally
- `npm run typecheck` — run TypeScript type checking
- `npm test` — run unit, property-based, and UI tests with Vitest
- `npm run check` — run Biome formatting and lint checks

## License

[MIT](./LICENSE)
