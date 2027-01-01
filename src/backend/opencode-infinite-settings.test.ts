import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  decodeOpenCodeInfiniteSettings,
  OPENCODE_INFINITE_SETTINGS_FILE,
  readOpenCodeInfiniteSettings,
} from "./opencode-infinite-settings";

const directories: string[] = [];

async function createUserDataDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "openbot-infinite-settings-"));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("OpenCode Infinite settings", () => {
  it("uses safe defaults when the settings file does not exist", async () => {
    const directory = await createUserDataDirectory();

    expect(readOpenCodeInfiniteSettings(directory)).toEqual({
      enabled: false,
      sidecarPath: null,
    });
  });

  it("reads a valid persisted configuration", async () => {
    const directory = await createUserDataDirectory();
    await writeFile(
      join(directory, OPENCODE_INFINITE_SETTINGS_FILE),
      JSON.stringify({
        version: 1,
        settings: { enabled: true, sidecarPath: "/opt/opencode-infinite/infinite-sidecar" },
      }),
    );

    expect(readOpenCodeInfiniteSettings(directory)).toEqual({
      enabled: true,
      sidecarPath: "/opt/opencode-infinite/infinite-sidecar",
    });
  });

  it("normalizes whitespace around a persisted absolute path", () => {
    expect(
      decodeOpenCodeInfiniteSettings({
        version: 1,
        settings: { enabled: true, sidecarPath: "  /opt/infinite-sidecar  " },
      }),
    ).toEqual({ enabled: true, sidecarPath: "/opt/infinite-sidecar" });
  });

  it("rejects a relative persisted sidecar path and falls back to defaults", () => {
    expect(
      decodeOpenCodeInfiniteSettings({
        version: 1,
        settings: { enabled: true, sidecarPath: "bin/infinite-sidecar" },
      }),
    ).toEqual({ enabled: false, sidecarPath: null });
  });

  it("falls back to defaults for an unsupported version or malformed file", async () => {
    const directory = await createUserDataDirectory();
    const path = join(directory, OPENCODE_INFINITE_SETTINGS_FILE);

    await writeFile(path, JSON.stringify({ version: 2, settings: { enabled: true, sidecarPath: null } }));
    expect(readOpenCodeInfiniteSettings(directory)).toEqual({ enabled: false, sidecarPath: null });

    await writeFile(path, "{not-json");
    expect(readOpenCodeInfiniteSettings(directory)).toEqual({ enabled: false, sidecarPath: null });
  });
});
