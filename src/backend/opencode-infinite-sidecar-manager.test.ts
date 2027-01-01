import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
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


  it("starts the configured sidecar, reports ownership, and stops only its child", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    const kill = vi.fn(() => true);
    child.kill = kill;
    const spawnProcess = vi.fn(() => child);
    let healthChecks = 0;
    const status = {
      ok: true,
      mode: "AUTO",
      active: "WARP",
      ip: "203.0.113.10",
      rotating: false,
      recovering: false,
      gate: "http://127.0.0.1:18120",
      controlProtocol: 2,
    };
    const client = {
      isHealthy: async () => ++healthChecks > 1,
      getStatus: async () => status,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({ client, binaryPath: executable, spawnProcess: spawnProcess as unknown as typeof import("node:child_process").spawn });

    try {
      await expect(Effect.runPromise(manager.start())).resolves.toEqual({ kind: "owned", status });
      expect(spawnProcess).toHaveBeenCalledOnce();
      Effect.runSync(manager.stop());
      expect(kill).toHaveBeenCalledOnce();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("kills its owned child when the status API fails during startup", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-status-error-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    const kill = vi.fn(() => true);
    child.kill = kill;
    let healthChecks = 0;
    const client = {
      isHealthy: async () => ++healthChecks > 1,
      getStatus: async () => {
        throw new Error("status endpoint failed");
      },
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: vi.fn(() => child) as unknown as typeof import("node:child_process").spawn,
    });

    try {
      await expect(Effect.runPromise(manager.start())).rejects.toThrow("status endpoint failed");
      expect(kill).toHaveBeenCalledOnce();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("force-kills an owned sidecar that ignores graceful shutdown", async () => {
    vi.useFakeTimers();
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-force-stop-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    Object.defineProperties(child, {
      exitCode: { value: null, writable: true },
      signalCode: { value: null, writable: true },
    });
    const kill = vi.fn(() => true);
    child.kill = kill;
    const health = deferred<boolean>();
    let healthChecks = 0;
    const client = {
      isHealthy: () => (++healthChecks === 1 ? Promise.resolve(false) : health.promise),
    } as unknown as OpenCodeInfiniteClient;
    const spawned = deferred<void>();
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: vi.fn(() => {
        spawned.resolve();
        return child;
      }) as unknown as typeof import("node:child_process").spawn,
      stopGracePeriodMs: 50,
    });

    try {
      const starting = Effect.runPromise(manager.start());
      await spawned.promise;
      Effect.runSync(manager.stop());
      expect(kill).toHaveBeenCalledWith("SIGTERM");
      health.resolve(false);
      await expect(starting).resolves.toEqual({ kind: "stopped" });
      await vi.advanceTimersByTimeAsync(50);
      expect(kill).toHaveBeenNthCalledWith(2, "SIGKILL");
    } finally {
      vi.useRealTimers();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("cancels force-kill escalation when the owned child exits gracefully", async () => {
    vi.useFakeTimers();
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-graceful-stop-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    Object.defineProperties(child, {
      exitCode: { value: null, writable: true },
      signalCode: { value: null, writable: true },
    });
    const kill = vi.fn(() => true);
    child.kill = kill;
    const health = deferred<boolean>();
    let healthChecks = 0;
    const client = {
      isHealthy: () => (++healthChecks === 1 ? Promise.resolve(false) : health.promise),
    } as unknown as OpenCodeInfiniteClient;
    const spawned = deferred<void>();
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: vi.fn(() => {
        spawned.resolve();
        return child;
      }) as unknown as typeof import("node:child_process").spawn,
      stopGracePeriodMs: 50,
    });

    try {
      const starting = Effect.runPromise(manager.start());
      await spawned.promise;
      Effect.runSync(manager.stop());
      expect(kill).toHaveBeenCalledWith("SIGTERM");
      child.emit("exit", 0, null);
      health.resolve(false);
      await expect(starting).resolves.toEqual({ kind: "stopped" });
      await vi.advanceTimersByTimeAsync(50);
      expect(kill).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("keeps the force-kill fallback if graceful signalling throws", async () => {
    vi.useFakeTimers();
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-signal-error-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    Object.defineProperties(child, {
      exitCode: { value: null, writable: true },
      signalCode: { value: null, writable: true },
    });
    const kill = vi.fn((signal?: NodeJS.Signals | number) => {
      if (signal === "SIGTERM") throw new Error("signal failed");
      return true;
    });
    child.kill = kill;
    const health = deferred<boolean>();
    let healthChecks = 0;
    const client = {
      isHealthy: () => (++healthChecks === 1 ? Promise.resolve(false) : health.promise),
    } as unknown as OpenCodeInfiniteClient;
    const spawned = deferred<void>();
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: vi.fn(() => {
        spawned.resolve();
        return child;
      }) as unknown as typeof import("node:child_process").spawn,
      stopGracePeriodMs: 50,
    });

    try {
      const starting = Effect.runPromise(manager.start());
      await spawned.promise;
      Effect.runSync(manager.stop());
      expect(kill).toHaveBeenCalledWith("SIGTERM");
      health.resolve(false);
      await expect(starting).resolves.toEqual({ kind: "stopped" });
      await vi.advanceTimersByTimeAsync(50);
      expect(kill).toHaveBeenNthCalledWith(2, "SIGKILL");
    } finally {
      vi.useRealTimers();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("does not kill a sidecar that was already running and adopted", async () => {
    const kill = vi.fn(() => true);
    const spawnProcess = vi.fn();
    const status = {
      ok: true,
      mode: "AUTO",
      active: "WARP",
      ip: "203.0.113.10",
      rotating: false,
      recovering: false,
      gate: "http://127.0.0.1:18120",
      controlProtocol: 2,
    };
    const client = {
      isHealthy: async () => true,
      getStatus: async () => status,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({ client, binaryPath: "/unused", spawnProcess: spawnProcess as unknown as typeof import("node:child_process").spawn });

    await expect(Effect.runPromise(manager.start())).resolves.toEqual({ kind: "adopted", status });
    Effect.runSync(manager.stop());
    expect(spawnProcess).not.toHaveBeenCalled();
    expect(kill).not.toHaveBeenCalled();
  });


  it("fails cleanly when the spawned sidecar exits before becoming healthy", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-exit-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    child.kill = vi.fn(() => true);
    let healthChecks = 0;
    const client = {
      isHealthy: async () => {
        healthChecks += 1;
        if (healthChecks === 1) return false;
        child.emit("exit", 0, null);
        return false;
      },
    } as unknown as OpenCodeInfiniteClient;
    const spawnProcess = vi.fn(() => child);
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: spawnProcess as unknown as typeof import("node:child_process").spawn,
    });

    try {
      await expect(Effect.runPromise(manager.start())).rejects.toThrow(
        "exited before its control API became healthy",
      );
      expect(spawnProcess).toHaveBeenCalledOnce();
      await expect(Effect.runPromise(manager.state())).resolves.toEqual({ kind: "stopped" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("does not report the sidecar as owned if it exits while status is being read", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-status-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    child.kill = vi.fn(() => true);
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
    let healthChecks = 0;
    const client = {
      isHealthy: async () => ++healthChecks > 1,
      getStatus: () => {
        statusRead.resolve();
        return status.promise;
      },
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: (() => child) as unknown as typeof import("node:child_process").spawn,
    });

    try {
      const starting = Effect.runPromise(manager.start());
      await statusRead.promise;
      child.emit("exit", 0, null);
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
      await expect(starting).rejects.toThrow("exited while its status was being read");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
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


  it("kills its owned child when startup times out", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-timeout-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    const kill = vi.fn(() => true);
    child.kill = kill;
    const client = {
      isHealthy: async () => false,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: (() => child) as unknown as typeof import("node:child_process").spawn,
      startTimeoutMs: 8,
      healthIntervalMs: 1,
    });

    try {
      await expect(Effect.runPromise(manager.start())).rejects.toThrow("within 8 ms");
      expect(kill).toHaveBeenCalledOnce();
      await expect(Effect.runPromise(manager.state())).resolves.toEqual({ kind: "stopped" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("reports a spawn error without leaving an owned child behind", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-spawn-error-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    const kill = vi.fn(() => true);
    child.kill = kill;
    const client = {
      isHealthy: async () => false,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: (() => {
        queueMicrotask(() => child.emit("error", new Error("simulated spawn failure")));
        return child;
      }) as unknown as typeof import("node:child_process").spawn,
      startTimeoutMs: 100,
      healthIntervalMs: 1,
    });

    try {
      await expect(Effect.runPromise(manager.start())).rejects.toThrow("failed to start: simulated spawn failure");
      expect(kill).not.toHaveBeenCalled();
      await expect(Effect.runPromise(manager.state())).resolves.toEqual({ kind: "stopped" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });


  it("terminates a newly spawned child when shutdown begins during its health check", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-stop-starting-"));
    const executable = join(directory, "infinite-sidecar");
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    await chmod(executable, 0o755);
    const child = new EventEmitter() as unknown as ChildProcess;
    const kill = vi.fn(() => true);
    child.kill = kill;
    const healthCheck = deferred<boolean>();
    const healthCheckStarted = deferred<void>();
    let healthChecks = 0;
    const client = {
      isHealthy: () => {
        healthChecks += 1;
        if (healthChecks === 1) return Promise.resolve(false);
        healthCheckStarted.resolve();
        return healthCheck.promise;
      },
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: executable,
      spawnProcess: (() => child) as unknown as typeof import("node:child_process").spawn,
    });

    try {
      const starting = Effect.runPromise(manager.start());
      await healthCheckStarted.promise;
      Effect.runSync(manager.stop());
      healthCheck.resolve(false);
      await expect(starting).resolves.toEqual({ kind: "stopped" });
      expect(kill).toHaveBeenCalledOnce();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });


  it("does not spawn a sidecar when start is requested after shutdown", async () => {
    const spawnProcess = vi.fn();
    const client = {
      isHealthy: async () => false,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({
      client,
      binaryPath: "/unused",
      spawnProcess: spawnProcess as unknown as typeof import("node:child_process").spawn,
    });

    Effect.runSync(manager.stop());

    await expect(Effect.runPromise(manager.start())).resolves.toEqual({ kind: "stopped" });
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("keeps stop idempotent and never kills an adopted sidecar", async () => {
    const kill = vi.fn(() => true);
    const status = {
      ok: true,
      mode: "AUTO",
      active: "WARP",
      ip: "203.0.113.10",
      rotating: false,
      recovering: false,
      gate: "http://127.0.0.1:18120",
      controlProtocol: 2,
    };
    const client = {
      isHealthy: async () => true,
      getStatus: async () => status,
    } as unknown as OpenCodeInfiniteClient;
    const manager = new OpenCodeInfiniteSidecarManager({ client });

    await expect(Effect.runPromise(manager.start())).resolves.toEqual({ kind: "adopted", status });
    Effect.runSync(manager.stop());
    Effect.runSync(manager.stop());
    expect(kill).not.toHaveBeenCalled();
    await expect(Effect.runPromise(manager.state())).resolves.toEqual({ kind: "stopped" });
  });

});
