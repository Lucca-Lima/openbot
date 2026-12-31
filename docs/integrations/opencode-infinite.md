# OpenCode Infinite integration

## Status

This document records the integration boundary for the first implementation. It does not enable the sidecar or change provider behaviour yet.

## Scope of the first phase

- Support the OpenCode provider only.
- Keep OpenBot's ACP process and OpenCode configuration ownership unchanged.
- Use one sidecar/gateway per OpenBot backend, not one per ACP agent.
- Inject only the proxy environment required by the gateway into OpenCode ACP processes.
- Keep route changes behind a stable local gateway so existing ACP processes do not need to be restarted.
- Expose manual connection controls first. Automatic free-limit recovery and session resume are out of scope.

## Compatibility constraints

1. Never replace or merge the sidecar's full environment response into an ACP process. In particular, preserve OpenBot's `OPENCODE_CONFIG_CONTENT`, plugin URLs, account keys, and agent-specific environment.
2. Preserve existing proxy variables unless the integration is explicitly enabled.
3. Preserve localhost and internal destinations in `NO_PROXY`; do not route OpenBot's local services through the external proxy.
4. The sidecar is a singleton because it owns fixed local ports and shared routing state.
5. The sidecar control token must remain local and must not be logged or exposed to the renderer.
6. Do not start the sidecar or change network routing by default until the user enables the integration.
7. Do not implement automatic quota recovery in this phase. OpenBot remains responsible for its own usage-limit events.

## Required sidecar contract before runtime implementation

The implementation must be based on the actual sidecar source/API, not assumptions. Confirm:

- Supported startup arguments and platform-specific binary names.
- Whether the sidecar can run its routing engine without the OpenCode host/SSE recovery watcher.
- How the control token is created, stored, and rotated.
- Exact response schema for the environment endpoint and which proxy variables it returns.
- Exact status, mode-selection, start, stop, and route-rotation endpoints and request bodies.
- Readiness and shutdown semantics, including what happens if another process already owns the ports.
- How binaries and supporting assets are licensed, built, checksummed, and distributed.

## OpenBot integration points

The OpenCode provider driver already creates ACP clients with an `extraEnv` callback. This is the intended injection point for a narrowly filtered proxy environment. The ACP connection launcher already merges that callback into the child process environment, so changing the generic ACP launcher is not required for this phase.

The sidecar lifecycle belongs in a backend-level service with a single owner and explicit start/stop semantics. It must not be created from each provider driver invocation.

## Validation plan

1. Unit-test proxy environment filtering and `NO_PROXY` preservation.
2. Test sidecar startup, readiness, token handling, and clean shutdown on Windows.
3. Verify that only OpenCode ACP children receive the gateway proxy variables.
4. Verify that OpenBot's generated `OPENCODE_CONFIG_CONTENT` and plugin URLs remain unchanged.
5. With an ACP process already running, rotate the gateway route and verify that the process continues using the new route.
6. Verify that disabling the integration restores the original environment and direct behaviour.
