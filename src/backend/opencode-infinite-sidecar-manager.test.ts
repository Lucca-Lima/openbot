import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { OpenCodeInfiniteClient } from "./opencode-infinite-client";
import { OpenCodeInfiniteSidecarManager } from "./opencode-infinite-sidecar-manager";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("OpenCodeInfiniteSidecarManager", () => {
  it("does not adopt a healthy sidecar after shutdown has started", async () => {
    const health = deferred<boolean>();
    let statusReads = 0;
    const client = {
      isHealthy: () => health.promise,
      getStatus: async () => {
        statusReads += 1;
        return {
          ok: true,
          mode: "AUTO",
          active: "WARP",
          ip: "203.0.113.10",
          rotating: false,
          recovering: false,
          gate: "http://127.0.0.1:18120",
          controlProtocol: 2,
        };
      },
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({ client });

    const starting = Effect.runPromise(manager.start());
    Effect.runSync(manager.stop());
    health.resolve(true);

    await expect(starting).resolves.toEqual({ kind: "stopped" });
    expect(statusReads).toBe(0);
  });
});
