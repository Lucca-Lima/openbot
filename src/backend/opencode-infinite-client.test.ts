import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { OpenCodeInfiniteClient } from "./opencode-infinite-client";
import {
  filterOpenCodeInfiniteProxyEnvironment,
  openCodeInfiniteProviderEnvironment,
  openCodeInfiniteProxyEnvironment,
  openCodeInfiniteStateDirectory,
} from "./opencode-infinite-client";

describe("OpenCode Infinite proxy environment", () => {
  it("injects only proxy variables and preserves local bypasses", () => {
    const result = openCodeInfiniteProxyEnvironment(
      {
        OPENBOT_OPENCODE_INFINITE_PROXY: "1",
        NO_PROXY: "internal.example,localhost",
        OPENCODE_CONFIG_CONTENT: "{secret}",
        PATH: "C:\\Windows\\System32",
      },
      "win32",
    );

    expect(result).toEqual({
      HTTP_PROXY: "http://127.0.0.1:18120",
      HTTPS_PROXY: "http://127.0.0.1:18120",
      ALL_PROXY: "http://127.0.0.1:18120",
      NO_PROXY: "internal.example,localhost,127.0.0.1,::1",
      no_proxy: "internal.example,localhost,127.0.0.1,::1",
    });
    expect(result).not.toHaveProperty("OPENCODE_CONFIG_CONTENT");
    expect(result).not.toHaveProperty("PATH");
  });

  it("does not inject proxy variables without explicit opt-in", () => {
    expect(openCodeInfiniteProxyEnvironment({ HTTP_PROXY: "http://proxy.example" }, "linux")).toEqual({});
  });

  it("filters untrusted sidecar environment keys", () => {
    expect(
      filterOpenCodeInfiniteProxyEnvironment(
        {
          HTTP_PROXY: " http://127.0.0.1:18120 ",
          OPENCODE_CONFIG_CONTENT: "{unexpected}",
          AUTO_JB: "enabled",
          PATH: "/usr/bin",
          HTTPS_PROXY: "",
        },
        {},
      ),
    ).toEqual({
      HTTP_PROXY: "http://127.0.0.1:18120",
      NO_PROXY: "localhost,127.0.0.1,::1",
      no_proxy: "localhost,127.0.0.1,::1",
    });
  });

  it("resolves the documented Windows state directory", () => {
    expect(openCodeInfiniteStateDirectory({ APPDATA: "C:\\Users\\Lucca\\AppData\\Roaming" }, "win32"))
      .toMatch(/[\\\\/]opencode-infinite-plugin$/u);
  });
});


  it("injects Infinite proxy variables only for the OpenCode provider", () => {
    const env = {
      OPENBOT_OPENCODE_INFINITE_PROXY: "1",
      OPENCODE_CONFIG_CONTENT: "{private}",
      PATH: "/usr/bin",
    };
    expect(openCodeInfiniteProviderEnvironment("opencode", env, "linux")).toMatchObject({
      HTTP_PROXY: "http://127.0.0.1:18120",
      HTTPS_PROXY: "http://127.0.0.1:18120",
      ALL_PROXY: "http://127.0.0.1:18120",
    });
    for (const provider of ["claude", "codex", "gemini", "cursor", "custom"]) {
      expect(openCodeInfiniteProviderEnvironment(provider, env, "linux")).toEqual({});
    }
  });

  it("does not leak agent configuration or executable paths into the proxy environment", () => {
    const result = openCodeInfiniteProviderEnvironment(
      "opencode",
      {
        OPENBOT_OPENCODE_INFINITE_PROXY: "1",
        OPENCODE_CONFIG_CONTENT: "{private-config}",
        AUTO_JB: "enabled",
        PATH: "/private/bin",
        HOME: "/private/home",
      },
      "win32",
    );
    expect(result).not.toHaveProperty("OPENCODE_CONFIG_CONTENT");
    expect(result).not.toHaveProperty("AUTO_JB");
    expect(result).not.toHaveProperty("PATH");
    expect(result).not.toHaveProperty("HOME");
  });

describe("OpenCode Infinite control API", () => {
  async function withClient(run: (client: OpenCodeInfiniteClient) => Promise<void>) {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-"));
    const tokenPath = join(directory, "control.token");
    await writeFile(tokenPath, "a".repeat(64), "utf8");
    const client = new OpenCodeInfiniteClient({
      tokenPath,
      controlUrl: "http://127.0.0.1:18130",
    });
    try {
      await run(client);
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  }

  it("sends the control token and rejects malformed JSON", async () => {
    await withClient(async (client) => {
      const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${"a".repeat(64)}`);
        return new Response("{not-json", { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);

      await expect(client.getStatus()).rejects.toThrow("invalid JSON");
      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });

  it("rejects JSON responses that are not objects", async () => {
    await withClient(async (client) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("[]", { status: 200 })));
      await expect(client.getStatus()).rejects.toThrow("unexpected response");
    });
  });

  it("returns a concise error for non-success HTTP responses", async () => {
    await withClient(async (client) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("unauthorized", { status: 401 })));
      await expect(client.getStatus()).rejects.toThrow("HTTP 401");
    });
  });

  it("rejects control URLs that are not loopback HTTP", async () => {
    expect(
      () => new OpenCodeInfiniteClient({ controlUrl: "https://example.com", tokenPath: "unused" }),
    ).toThrow("loopback URL");
  });

  it("does not make a request when the control token is malformed", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-"));
    const tokenPath = join(directory, "control.token");
    await writeFile(tokenPath, "not-a-valid-token", "utf8");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new OpenCodeInfiniteClient({ tokenPath });
      await expect(client.getStatus()).rejects.toThrow("missing or malformed");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("converts fetch timeouts into a useful control API error", async () => {
    await withClient(async (client) => {
      const timeout = new DOMException("The operation timed out", "TimeoutError");
      vi.stubGlobal("fetch", vi.fn(async () => { throw timeout; }));
      await expect(client.getStatus()).rejects.toThrow("request timed out");
    });
  });

});
