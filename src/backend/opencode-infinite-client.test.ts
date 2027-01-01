import { describe, expect, it } from "vitest";
import { filterOpenCodeInfiniteProxyEnvironment } from "./opencode-infinite-client";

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
