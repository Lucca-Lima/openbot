import { describe, expect, it, vi } from "vitest";
import {
  filterOpenCodeInfiniteProxyEnvironment,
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
      .toBe("C:\\Users\\Lucca\\AppData\\Roaming\\opencode-infinite-plugin");
  });
});
