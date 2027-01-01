import { readFile } from "node:fs/promises";

const DEFAULT_CONTROL_URL = "http://127.0.0.1:18130";
const PROXY_ENV_NAMES = new Set([
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "NO_PROXY",
  "no_proxy",
]);

const LOCAL_NO_PROXY = ["localhost", "127.0.0.1", "::1"];

export type OpenCodeInfiniteMode =
  | "AUTO" | "WARP" | "TOR" | "PROXY" | "SOCKS" | "MULLVAD"
  | "WINDSCRIBE" | "PSIPHON" | "LANTERN" | "URNETWORK" | "NONE";

export interface OpenCodeInfiniteStatus {
  readonly ok: boolean;
  readonly mode: OpenCodeInfiniteMode | string;
  readonly active: string;
  readonly proxy: string | null;
  readonly ip: string;
  readonly burned: number;
  readonly rotating: boolean;
  readonly recovering: boolean;
  readonly gate: string;
  readonly control: string;
  readonly controlProtocol: number;
  readonly message: string;
}

export type OpenCodeInfiniteMode =
  | "AUTO"
  | "WARP"
  | "TOR"
  | "PROXY"
  | "SOCKS"
  | "MULLVAD"
  | "WINDSCRIBE"
  | "PSIPHON"
  | "LANTERN"
  | "URNETWORK"
  | "NONE";

export interface OpenCodeInfiniteStatus {
  readonly ok: boolean;
  readonly mode: string;
  readonly active: string;
  readonly ip: string;
  readonly rotating: boolean;
  readonly recovering: boolean;
  readonly gate: string;
  readonly controlProtocol: number;
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/gu, "").toLowerCase();
  return host === "localhost" || host === "::1" || host === "127.0.0.1";
}

function controlUrl(value = DEFAULT_CONTROL_URL): URL {
  const url = new URL(value);
  if (url.protocol !== "http:" || !isLoopbackHostname(url.hostname) || url.username || url.password) {
    throw new Error("OpenCode Infinite control URL must be an unauthenticated HTTP loopback URL.");
  }
  return url;
}

/** Keep only proxy variables; never pass Infinite's OpenCode config or other host settings to ACP. */
export function filterOpenCodeInfiniteProxyEnvironment(
  source: Readonly<Record<string, unknown>>,
  inherited: Readonly<Record<string, string | undefined>> = {},
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (!PROXY_ENV_NAMES.has(name) || typeof value !== "string" || value.trim() === "") continue;
    result[name] = value.trim();
  }

  const noProxy = new Set<string>();
  for (const value of [inherited.NO_PROXY, inherited.no_proxy, result.NO_PROXY, result.no_proxy]) {
    for (const entry of (value ?? "").split(",")) {
      const trimmed = entry.trim();
      if (trimmed) noProxy.add(trimmed);
    }
  }
  for (const host of LOCAL_NO_PROXY) noProxy.add(host);

  if (noProxy.size > 0) {
    const value = [...noProxy].join(",");
    result.NO_PROXY = value;
    result.no_proxy = value;
  }
  return result;
}

export class OpenCodeInfiniteClient {
  readonly #baseUrl: URL;
  readonly #tokenPath: string;

  constructor(options: { readonly tokenPath: string; readonly controlUrl?: string }) {
    this.#baseUrl = controlUrl(options.controlUrl);
    this.#tokenPath = options.tokenPath;
  }

  async #request<T>(path: string, method: "GET" | "POST" = "GET"): Promise<T> {
    const token = (await readFile(this.#tokenPath, "utf8")).trim();
    if (!/^[0-9a-f]{64}$/.test(token)) {
      throw new Error("OpenCode Infinite control token is missing or malformed.");
    }

    const url = new URL(path, this.#baseUrl);
    if (url.origin !== this.#baseUrl.origin) throw new Error("Invalid OpenCode Infinite API path.");

    const response = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      throw new Error(`OpenCode Infinite API returned HTTP ${response.status} for ${path}.`);
    }
    return (await response.json()) as T;
  }

  getStatus(): Promise<OpenCodeInfiniteStatus> {
    return this.#request("/status");
  }

  getStatus(): Promise<OpenCodeInfiniteStatus> {
    return this.#request("/status");
  }

  setMode(mode: OpenCodeInfiniteMode): Promise<{ readonly ok: boolean; readonly mode?: string; readonly message?: string }> {
    return this.#request(`/mode?mode=${encodeURIComponent(mode)}`, "POST");
  }

  rotate(): Promise<{ readonly ok: boolean; readonly ip?: string; readonly proxy?: string; readonly message?: string }> {
    return this.#request("/new-ip", "POST");
  }

  stop(): Promise<{ readonly ok: boolean; readonly message?: string }> {
    return this.#request("/stop", "POST");
  }

  async getProxyEnvironment(
    inherited: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<Record<string, string>> {
    const serviceEnvironment = await this.#request<Record<string, unknown>>("/env");
    return filterOpenCodeInfiniteProxyEnvironment(serviceEnvironment, inherited);
  }

  setMode(mode: OpenCodeInfiniteMode): Promise<{ readonly ok: boolean; readonly mode?: string }> {
    return this.#request(`/mode?mode=${encodeURIComponent(mode)}`, "POST");
  }

  rotate(attempts = 5): Promise<{ readonly ok: boolean; readonly ip?: string; readonly mode?: string }> {
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 20) {
      throw new Error("Rotation attempts must be an integer between 1 and 20.");
    }
    return this.#request(`/rotate?attempts=${attempts}`, "POST");
  }
}
