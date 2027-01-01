# OpenCode Infinite handoff

## Goal

Continue the OpenCode Infinite integration in this fork. Keep the integration limited to the OpenCode provider. The first release must provide manual controls. Do not add automatic quota recovery or session resume.

## Work branch

- Repository: `Lucca-Lima/openbot`
- Branch: `feature/openbot-infinite`
- Upstream project: `openbot-hub/openbot`
- Integration notes: `docs/integrations/opencode-infinite.md`
- Backend client: `src/backend/opencode-infinite-client.ts`
- Provider injection: `src/backend/provider-drivers.ts`
- Release note: `changelog.d/opencode-infinite-client.md`

## Read before editing

1. Read the root `AGENTS.md`.
2. Read `src/backend/AGENTS.md` before backend changes.
3. Read `docs/integrations/opencode-infinite.md` for the verified API contract and current state.
4. Read the relevant renderer, main-process, contracts, and remote `AGENTS.md` files before changing those areas.
5. Follow the repository's existing Effect, IPC, settings, i18n, and joined-server patterns. Do not invent a parallel architecture.

## Implemented

- A client for the loopback control API at `127.0.0.1:18130`.
- State directory and `control.token` path resolution.
- Bearer-token validation and protocol 2 health check.
- Loopback-only HTTP control URL validation.
- Proxy environment filtering. Do not forward `OPENCODE_CONFIG_CONTENT`, Auto JB values, account data, or unrelated environment variables.
- An explicit opt-in proxy bridge. Only OpenCode ACP child processes receive the stable gateway proxy at `127.0.0.1:18120`.
- Manual API methods for status, options, mode, auto-route, IP check, clear-burned, and new-IP.
- Documentation of the integration boundary and license risk.

## Not implemented

- Automatic discovery of the OpenCode plugin package root. The manager currently accepts the explicit `INFINITE_SIDECAR` executable override and can adopt a healthy local instance.
- Persisted user setting and settings UI.
- Main/renderer IPC and joined-server support.
- End-to-end verification with a real Infinite sidecar.
- Confirmed local tests, typecheck, or lint results.

## Required next steps

1. Review the upstream GPL-3.0-only terms against this repository's PolyForm Noncommercial 1.0.0 license. Do not copy upstream source or bundle its binary before a maintainer approves the distribution model.
2. `AgentService` lifecycle wiring is present: it starts or adopts the sidecar before provider startup when `OPENBOT_OPENCODE_INFINITE_PROXY=1`, and stops only an owned child after provider clients stop. Keep this order when changing shutdown.
3. Implement reliable OpenCode plugin-root discovery for each OS. Do not guess paths from OpenBot's installation directory; keep `INFINITE_SIDECAR` as the explicit override.
4. Decide whether an enabled-but-missing sidecar should fail backend initialization or degrade by disabling the proxy bridge. Current behaviour is fail-fast before providers start; the default remains disabled.
5. Add a persisted setting and the complete settings path using the repository's existing contracts, IPC, renderer, web, mobile-if-applicable, and joined-server rules.
6. Connect manual controls through validated local IPC. Do not expose the control token or arbitrary options. Decide and document the joined-server behaviour before shipping; the sidecar runs on the host that owns the OpenCode process.
7. Add validation using repository-approved checks. Root guidance restricts standalone Vitest files; do not add another unit test file. Prefer an existing E2E path when it covers a protected or core flow.
8. Update this document and `docs/integrations/opencode-infinite.md` after each meaningful stage. Keep the changelog accurate.

## Safety rules

- Do not change the default provider network path.
- Do not inject proxy variables into non-OpenCode providers or OpenCode profile-generation processes.
- Preserve inherited `NO_PROXY` values and bypass loopback.
- Never expose the control token to renderer code, logs, diagnostics, or IPC payloads.
- Never copy the full `/env` response into an ACP process.
- Never call `/stop` on a sidecar unless OpenBot started and owns that process.
- Never terminate an unknown process because it uses port 18130.
- Do not implement automatic quota recovery in this phase.
- Do not open a pull request unless the user asks.

## Suggested instruction for the next coding agent

Read the root `AGENTS.md`, `src/backend/AGENTS.md`, and the two OpenCode Infinite integration documents first. Inspect the current branch and working tree. Continue with the next incomplete step. Follow existing architecture and licensing constraints. Make focused commits on `feature/openbot-infinite`. Do not claim tests passed unless you ran them and can report the exact command and result.


### Latest progress: backend control surface
- `OpenCodeInfiniteSidecarManager` exposes Effect operations for snapshot (status + options), rotate, IP check, clear burned entries, set mode, and set auto-route.
- `AgentService` exposes matching methods and rejects calls when the integration was not enabled at backend startup.
- These are backend-only methods so far. Desktop IPC endpoints, runtime decoders, and renderer controls remain to be implemented; do not claim the settings UI is available.
- Review the new manager methods and add focused tests before wiring untrusted renderer input into them. In particular, validate mode strings at the IPC boundary against the exact supported union.
