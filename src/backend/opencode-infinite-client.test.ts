import { describe, expect, it } from "vitest";
import {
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
