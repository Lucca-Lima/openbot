import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OpenCodeInfiniteClient,
  filterOpenCodeInfiniteProxyEnvironment,
  openCodeInfiniteProxyEnvironment,
  openCodeInfiniteStateDirectory,
  openCodeInfiniteTokenPath,
} from "./opencode-infinite-client";

describe("filterOpenCodeInfiniteProxyEnvironment", () => {
  it("keeps only proxy variables from the sidecar response", () => {
    expect(
      filterOpenCodeInfiniteProxyEnvironment({
        HTTP_PROXY: " http://127.0.0.1:18120 ",
        HTTPS_PROXY: "http://127.0.0.1:18120",
        OPENCODE_CONFIG_CONTENT: "{\"plugins\":[]}",
        OPENCODE_INFINITE_AUTO_JB_FILE: "C:/private/agents.md",
        HOME: "C:/Users/test",
      }),
    ).toEqual({
      HTTP_PROXY: "http://127.0.0.1:18120",
      HTTPS_PROXY: "http://127.0.0.1:18120",
      NO_PROXY: "localhost,127.0.0.1,::1",
      no_proxy: "localhost,127.0.0.1,::1",
    });
  });

  it("preserves existing NO_PROXY entries and always bypasses loopback", () => {
    expect(
      filterOpenCodeInfiniteProxyEnvironment(
        { ALL_PROXY: "socks5://127.0.0.1:18120", NO_PROXY: "api.internal,localhost" },
        { NO_PROXY: "localhost,127.0.0.1", no_proxy: "metadata.internal" },
      ),
    ).toEqual({
      ALL_PROXY: "socks5://127.0.0.1:18120",
      NO_PROXY: "localhost,127.0.0.1,metadata.internal,api.internal,::1",
      no_proxy: "localhost,127.0.0.1,metadata.internal,api.internal,::1",
    });
  });

  it("ignores empty, non-string and unrelated values", () => {
    expect(
      filterOpenCodeInfiniteProxyEnvironment({
        HTTP_PROXY: "",
        HTTPS_PROXY: 42,
        http_proxy: " ",
        NO_PROXY: " ",
        OPENCODE_CONFIG_CONTENT: "must not leak",
      }),
    ).toEqual({
      NO_PROXY: "localhost,127.0.0.1,::1",
      no_proxy: "localhost,127.0.0.1,::1",
    });
  });
});

describe("OpenCode Infinite state paths", () => {
  it("uses INFINITE_STATE_DIR when explicitly set", () => {
    expect(
      openCodeInfiniteStateDirectory({
        INFINITE_STATE_DIR: "/custom/infinite-state",
        APPDATA: "/windows/appdata",
        HOME: "/home/test",
      }, "linux"),
    ).toBe("/custom/infinite-state");
    expect(
      openCodeInfiniteTokenPath({ INFINITE_STATE_DIR: "/custom/infinite-state" }, "linux"),
    ).toBe("/custom/infinite-state/control.token");
  });

  it("uses XDG_CONFIG_HOME on Unix", () => {
    expect(
      openCodeInfiniteStateDirectory({ XDG_CONFIG_HOME: "/config", HOME: "/home/test" }, "linux"),
    ).toBe("/config/opencode-infinite-plugin");
  });

  it("falls back to HOME/.config on Unix", () => {
    expect(openCodeInfiniteStateDirectory({ HOME: "/home/test" }, "linux")).toBe(
      "/home/test/.config/opencode-infinite-plugin",
    );
  });
});

describe("openCodeInfiniteProxyEnvironment", () => {
  it("does not alter ACP networking unless explicitly enabled", () => {
    expect(openCodeInfiniteProxyEnvironment({})).toEqual({});
    expect(openCodeInfiniteProxyEnvironment({ OPENBOT_OPENCODE_INFINITE_PROXY: "0" })).toEqual({});
  });

  it("avoids duplicate case variants on Windows", () => {
    expect(
      openCodeInfiniteProxyEnvironment({ OPENBOT_OPENCODE_INFINITE_PROXY: "1" }, "win32"),
    ).toEqual({
      HTTP_PROXY: "http://127.0.0.1:18120",
      HTTPS_PROXY: "http://127.0.0.1:18120",
      ALL_PROXY: "http://127.0.0.1:18120",
      NO_PROXY: "localhost,127.0.0.1,::1",
      no_proxy: "localhost,127.0.0.1,::1",
    });
  });

  it("routes only the opted-in OpenCode process through the stable local gateway", () => {
    expect(
      openCodeInfiniteProxyEnvironment({
        OPENBOT_OPENCODE_INFINITE_PROXY: "1",
        NO_PROXY: "internal.example",
      }, "linux"),
    ).toEqual({
      HTTP_PROXY: "http://127.0.0.1:18120",
      HTTPS_PROXY: "http://127.0.0.1:18120",
      ALL_PROXY: "http://127.0.0.1:18120",
      http_proxy: "http://127.0.0.1:18120",
      https_proxy: "http://127.0.0.1:18120",
      all_proxy: "http://127.0.0.1:18120",
      NO_PROXY: "internal.example,localhost,127.0.0.1,::1",
      no_proxy: "internal.example,localhost,127.0.0.1,::1",
    });
  });
});

describe("OpenCodeInfiniteClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects non-loopback or non-HTTP control endpoints", () => {
    expect(() => new OpenCodeInfiniteClient({ controlUrl: "https://127.0.0.1:18130" })).toThrow(
      /loopback/u,
    );
    expect(() => new OpenCodeInfiniteClient({ controlUrl: "http://example.com:18130" })).toThrow(
      /loopback/u,
    );
  });

  it("authenticates control requests with the local token", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-"));
    const token = "a".repeat(64);
    await writeFile(join(directory, "control.token"), token, "utf8");
    const fetchMock = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
      return new Response(JSON.stringify({ ok: true, controlProtocol: 2 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new OpenCodeInfiniteClient({
        tokenPath: join(directory, "control.token"),
      });
      await expect(client.isHealthy()).resolves.toBe(true);
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("sends authenticated JSON when updating options and exposes manual controls", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-"));
    await writeFile(join(directory, "control.token"), "c".repeat(64), "utf8");
    const fetchMock = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${"c".repeat(64)}`);
      if (init?.method === "POST" && init.body) {
        expect(new Headers(init.headers).get("content-type")).toBe("application/json");
        expect(JSON.parse(String(init.body))).toEqual({ mode: "TOR" });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new OpenCodeInfiniteClient({ tokenPath: join(directory, "control.token") });
      await client.updateOptions({ mode: "TOR" });
      await client.clearBurned();
      await client.checkIp();
      await client.setAutoRoute(true);
      await client.setMode("TOR");
      await client.rotate();
      expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname + new URL(String(url)).search)).toEqual([
        "/options",
        "/clear-burned",
        "/check-ip",
        "/auto-route?on=1",
        "/mode?mode=TOR",
        "/new-ip",
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects a healthy HTTP response using an unsupported control protocol", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-"));
    await writeFile(join(directory, "control.token"), "b".repeat(64), "utf8");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true, controlProtocol: 1 }), { status: 200 })),
    );
    try {
      const client = new OpenCodeInfiniteClient({ tokenPath: join(directory, "control.token") });
      await expect(client.isHealthy()).resolves.toBe(false);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
