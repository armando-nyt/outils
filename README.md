# outils

A lightweight, privacy-first collection of self-hosted developer utilities.

## Utilities

The home page (`/`) lists every tool, each shown by a labelled example of what it reads.

- **IPv4 CIDR Calculator** (`/cidr`): Live IPv4 subnet calculations for `/0`–`/32` (including `/31` point-to-point and `/32` host route semantics), input validation, one-click copying, and a 32-bit network/host bit breakdown.
- **JSON Inspector** (`/json`): Format, validate, minify, and interactively explore JSON with per-field collapse/expand, depth controls, value masking, JSONPath/value copying, and a clean screenshot view.
- **YAML and JSON Converter** (`/yaml`): Convert between YAML and JSON by editing either side, with long numbers and key order kept, aliases and `<<` merge keys expanded, several documents turned into a list, errors that say where the problem is, and notes on what JSON cannot hold or what older YAML 1.1 tools read differently.
- **Cron Interpreter** (`/cron`): Write a schedule field by field, or parse 5-field POSIX/Vixie cron expressions and `@`-nicknames, with plain-English descriptions of the whole and of each field, POSIX day-of-month/day-of-week notices, and the next 10 scheduled runs in Local or UTC time.
- **JWT Inspector** (`/jwt`): Decode compact JWTs locally in the browser with RFC 4648 Base64URL/UTF-8 decoding, 64-bit integer precision preservation, RFC 7519 standard claims and expiry status, signature metadata, and `alg: none` / empty-signature / JWE notices.
- **Text Diff** (`/diff`): Compare two texts line by line and word by word, side by side or in one column, with unchanged stretches folded, options to ignore whitespace and case, hidden characters made visible, and a copyable patch for `git apply`.
- **Encode and Decode** (`/encode`): Convert between text and Base64, Base64URL, URL encoding or hex by editing either side, with errors that say where the problem is, suggestions when pasted text looks like another format, and bytes that are not UTF-8 text shown as hex.

## Privacy

All calculations run locally in your browser:

- User inputs are never transmitted to a server.
- No analytics, telemetry, external scripts, or externally hosted fonts.
- No accounts, database, or persistent storage of user inputs.
- Zero third-party runtime services.

Client-side execution reduces data exposure, though it does not replace auditing the code or securing the browser and hosting environment.

## Development

Requires Node.js 22.13+ (or 24, or 26+) and `git` (for resolving the pinned `chico` git dependency).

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

## Container

`outils` packages as a stateless, non-root `caddy:2-alpine` static container listening on port `8080` with no persistent volumes required.

```sh
docker build \
  --build-arg APP_VERSION=0.2.0 \
  --build-arg GIT_SHA=$(git rev-parse --short HEAD) \
  --build-arg BUILD_TIME=$(date -u +"%Y-%m-%dT%H:%M:%SZ") \
  -t outils:local .

docker run --rm -p 8080:8080 outils:local
```

Endpoints:

- `/` — application UI
- `/healthz` — plain-text `200 ok` health check
- `/version.json` — build metadata (`name`, `version`, `commit`, `builtAt`)

### Published Images

On merges to `main` and `v*` tags, GitHub Actions builds, smoke-tests, and publishes multi-arch (`linux/amd64`, `linux/arm64`) images to GHCR:

```sh
ghcr.io/armando-nyt/outils:sha-<short-commit>
```

Prefer pinning deployments to an explicit commit tag or immutable image digest (`@sha256:...`).

## License

[MIT](./LICENSE)
