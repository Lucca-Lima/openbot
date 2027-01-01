import { readFileSync } from "node:fs";
import { join } from "node:path";

export const OPENCODE_INFINITE_SETTINGS_FILE = "openbot-opencode-infinite-v1.json";

export interface OpenCodeInfiniteSettings {
  readonly enabled: boolean;
  readonly sidecarPath: string | null;
}

const DEFAULT_SETTINGS: OpenCodeInfiniteSettings = {
  enabled: false,
  sidecarPath: null,
};

/**
 * Reads the opt-in configuration from the OpenBot user-data directory.
 * Invalid or unreadable files fail closed: Infinite stays disabled.
 */
export function readOpenCodeInfiniteSettings(userDataPath: string): OpenCodeInfiniteSettings {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(userDataPath, OPENCODE_INFINITE_SETTINGS_FILE), "utf8"));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("version" in parsed) ||
      parsed.version !== 1 ||
      !("settings" in parsed) ||
      typeof parsed.settings !== "object" ||
      parsed.settings === null
    ) return DEFAULT_SETTINGS;

    const settings = parsed.settings as Record<string, unknown>;
    if (typeof settings.enabled !== "boolean") return DEFAULT_SETTINGS;
    const sidecarPath =
      settings.sidecarPath === null || settings.sidecarPath === undefined
        ? null
        : typeof settings.sidecarPath === "string" && settings.sidecarPath.trim()
          ? settings.sidecarPath.trim()
          : null;

    return { enabled: settings.enabled, sidecarPath };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
