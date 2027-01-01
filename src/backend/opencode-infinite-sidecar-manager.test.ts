import { tmpdir } from "node:os";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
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
  it("does not report an adopted sidecar if shutdown starts while reading status", async () => {
    const statusRead = deferred<void>();
    const status = deferred<{
      ok: boolean;
      mode: string;
      active: string;
      ip: string;
      rotating: boolean;
      recovering: boolean;
      gate: string;
      controlProtocol: number;
    }>();
    const client = {
      isHealthy: async () => true,
      getStatus: () => {
        statusRead.resolve();
        return status.promise;
      },
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({ client });

    const starting = Effect.runPromise(manager.start());
    await statusRead.promise;
    Effect.runSync(manager.stop());
    status.resolve({
      ok: true,
      mode: "AUTO",
      active: "WARP",
      ip: "203.0.113.10",
      rotating: false,
      recovering: false,
      gate: "http://127.0.0.1:18120",
      controlProtocol: 2,
    });

    await expect(starting).resolves.toEqual({ kind: "stopped" });
  });

  it("does not execute a control action after shutdown starts during health check", async () => {
    const health = deferred<boolean>();
    const rotate = vi.fn(async () => ({ ok: true }));
    const client = {
      isHealthy: () => health.promise,
      rotate,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({ client });

    const rotating = Effect.runPromise(manager.rotate());
    Effect.runSync(manager.stop());
    health.resolve(true);

    await expect(rotating).rejects.toThrow("shutting down");
    expect(rotate).not.toHaveBeenCalled();
  });



  it("rejects a relative sidecar executable path", async () => {
    const client = {
      isHealthy: async () => false,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: "bin/infinite-sidecar",
    });

    await expect(Effect.runPromise(manager.start())).rejects.toThrow("path must be absolute");
  });

  it("shares one in-flight start between concurrent callers", async () => {
    const health = deferred<boolean>();
    let healthChecks = 0;
    const client = {
      isHealthy: () => {
        healthChecks += 1;
        return health.promise;
      },
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({ client });

    const first = Effect.runPromise(manager.start());
    const second = Effect.runPromise(manager.start());
    await Promise.resolve();
    Effect.runSync(manager.stop());
    health.resolve(false);

    await expect(Promise.all([first, second])).resolves.toEqual([
      { kind: "stopped" },
      { kind: "stopped" },
    ]);
    expect(healthChecks).toBe(1);
  });


  it("rejects a directory supplied as the sidecar executable", async () => {
    const client = {
      isHealthy: async () => false,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: tmpdir(),
    });

    await expect(Effect.runPromise(manager.start())).rejects.toThrow("must point to a file");
  });

});
