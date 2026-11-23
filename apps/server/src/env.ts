import * as Config from "effect/Config";

/** Current name prefix for Kilby settings. */
export const ENV_PREFIX = "KILBY_";
/** The pre-rename prefix. Supported indefinitely; KILBY_ wins when both are set. */
export const LEGACY_ENV_PREFIX = "T3CODE_";

export const envName = (name: string) => `${ENV_PREFIX}${name}`;
export const legacyEnvName = (name: string) => `${LEGACY_ENV_PREFIX}${name}`;

/** Reads KILBY_<name>, falling back to T3CODE_<name>. */
export const envConfig = <A>(
  read: (name: string) => Config.Config<A>,
  name: string,
): Config.Config<A> => read(envName(name)).pipe(Config.orElse(() => read(legacyEnvName(name))));

export const readEnvSetting = (
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined => env[envName(name)] ?? env[legacyEnvName(name)];

/** Every suffix with a supported KILBY_ spelling, so the deprecation notice never names one that does not work. */
export const ALIASED_ENV_NAMES = [
  "AUTO_BOOTSTRAP_PROJECT_FROM_CWD",
  "BOOTSTRAP_FD",
  "DEV_ALLOWED_ORIGINS",
  "DEV_AUTH_TOKEN",
  "DEV_MANAGED_POLICY_PATH",
  "ENVIRONMENT_LABEL",
  "ENVIRONMENT_MACHINE_KIND",
  "HOME",
  "HOST",
  "HOST_ID",
  "LAN",
  "LOG_LEVEL",
  "LOG_WS_EVENTS",
  "MODE",
  "NO_BROWSER",
  "OTLP_EXPORT_INTERVAL_MS",
  "OTLP_HEADERS",
  "OTLP_LOGS_URL",
  "OTLP_METRICS_URL",
  "OTLP_PROTOCOL",
  "OTLP_TRACES_URL",
  "PORT",
  "POSTHOG_HOST",
  "POSTHOG_KEY",
  "RESOURCE_MONITOR_PATH",
  "SERVER_BROWSER_SANDBOX",
  "STARTUP_PROFILE_DIR",
  "TAILSCALE_SERVE",
  "TAILSCALE_SERVE_PORT",
  "TANSTACK_SOURCE",
  "TELEMETRY_ENABLED",
  "TELEMETRY_FLUSH_BATCH_SIZE",
  "TELEMETRY_MAX_BUFFERED_EVENTS",
  "TRACE_BATCH_WINDOW_MS",
  "TRACE_FILE",
  "TRACE_MAX_BYTES",
  "TRACE_MAX_FILES",
  "TRACE_MIN_LEVEL",
  "TRACE_TIMING_ENABLED",
] as const;

const announced = new Set<string>();

/**
 * One line per still-set legacy variable, once per process. A value the canonical name
 * shadows is not in use, so it gets no notice.
 */
export const logLegacyEnvSettings = (env: NodeJS.ProcessEnv = process.env): void => {
  for (const name of ALIASED_ENV_NAMES) {
    const legacy = legacyEnvName(name);
    if (env[legacy] === undefined || env[legacy]?.trim() === "") continue;
    if (env[envName(name)] !== undefined || announced.has(legacy)) continue;
    announced.add(legacy);
    process.stderr.write(
      `[kilby] ${legacy} still works, but ${envName(name)} is the current name.\n`,
    );
  }
};
