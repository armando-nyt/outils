# Project Overview & Roadmap

## Objectives

1. Build genuinely useful, privacy-first developer utilities for everyday engineering work.
2. Exercise [Chico](https://github.com/armando-nyt/chico) in a real application and record practical library feedback in [`CHICO_FEEDBACK.md`](./CHICO_FEEDBACK.md).
3. Establish and validate a clean, repeatable container packaging and deployment pipeline.

## Scope — v0.1.0

- IPv4 CIDR calculator (`/0`–`/32`, including `/31` and `/32` semantics)
- Pure, independently testable networking module
- Reactive Chico UI with accessible validation, copying, and network/host bit visualization

Additional utilities will be considered only after v0.1.0 and its packaging/CI/deployment pipeline have been validated.

## Phases

1. **Discovery** — Inspect Chico, establish consumption strategy, tooling, and architecture. *(Completed)*
2. **Local application** — Build and verify the IPv4 CIDR calculator locally. *(Completed)*
3. **Packaging** — Production static build, multi-stage Dockerfile (Caddy), security headers, health check, version metadata. *(Completed)*
4. **Continuous integration** — GitHub Actions for lint, typecheck, tests, build, container smoke test, and GHCR image publishing. *(In progress)*
5. **Deployment** — Manual deployment and rollback validation in Dokploy.
6. **GitOps** — Handled in a separate infrastructure repository.
