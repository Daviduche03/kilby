import { OtlpHeadersFromString, OtlpProtocol } from "@kilby/shared/observability";
import * as Config from "effect/Config";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Option from "effect/Option";

const envName = (name: string) => `KILBY_${name}`;
const legacyEnvName = (name: string) => `T3CODE_${name}`;
const envConfig = <A>(read: (name: string) => Config.Config<A>, name: string): Config.Config<A> =>
  read(envName(name)).pipe(Config.orElse(() => read(legacyEnvName(name))));

const trimNonEmptyOption = (value: string): Option.Option<string> => {
  const trimmed = value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
};

export const trimmedString = (name: string) =>
  Config.String(name).pipe(Config.option, Config.map(Option.flatMap(trimNonEmptyOption)));

const optionalBoolean = (name: string) =>
  envConfig(Config.Boolean, name).pipe(Config.option, Config.map(Option.getOrElse(() => false)));

const kilbyTrimmedString = (name: string) =>
  envConfig(Config.String, name).pipe(
    Config.option,
    Config.map(Option.flatMap(trimNonEmptyOption)),
  );

const commaSeparatedStrings = (name: string) =>
  kilbyTrimmedString(name).pipe(
    Config.map(
      Option.match({
        onNone: () => [],
        onSome: (value) =>
          value
            .split(",")
            .map((entry) => entry.trim())
            .filter((entry) => entry.length > 0),
      }),
    ),
  );

const compactEnv = (env: Readonly<Record<string, string | undefined>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );

const ALIASED_ENV_NAMES = [
  "COMMIT_HASH",
  "DESKTOP_APP_USER_MODEL_ID",
  "DESKTOP_HTTPS_ENDPOINTS",
  "DESKTOP_LAN_HOST",
  "DESKTOP_LAUNCHER_PATH",
  "DESKTOP_MOCK_UPDATES",
  "DESKTOP_MOCK_UPDATE_SERVER_PORT",
  "DISABLE_AUTO_UPDATE",
  "HOME",
  "OTLP_EXPORT_INTERVAL_MS",
  "OTLP_HEADERS",
  "OTLP_LOGS_URL",
  "OTLP_METRICS_URL",
  "OTLP_PROTOCOL",
  "OTLP_TRACES_URL",
  "PORT",
] as const;

const announced = new Set<string>();

/** Mirrors the server's notice: one line per still-set legacy variable, once per process. */
export const logLegacyDesktopEnvSettings = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): void => {
  for (const name of ALIASED_ENV_NAMES) {
    const legacy = legacyEnvName(name);
    if (!env[legacy]?.trim() || env[envName(name)] !== undefined || announced.has(legacy)) continue;
    announced.add(legacy);
    process.stderr.write(
      `[kilby] ${legacy} still works, but ${envName(name)} is the current name.\n`,
    );
  }
};

export const DesktopConfig = Config.all({
  appDataDirectory: trimmedString("APPDATA"),
  xdgConfigHome: trimmedString("XDG_CONFIG_HOME"),
  xdgDataHome: trimmedString("XDG_DATA_HOME"),
  t3Home: kilbyTrimmedString("HOME"),
  devServerUrl: Config.URL("VITE_DEV_SERVER_URL").pipe(Config.option),
  appUserModelIdOverride: kilbyTrimmedString("DESKTOP_APP_USER_MODEL_ID"),
  devRemoteT3ServerEntryPath: trimmedString("T3CODE_DEV_REMOTE_T3_SERVER_ENTRY_PATH"),
  configuredBackendPort: envConfig(Config.Port, "PORT").pipe(Config.option),
  commitHashOverride: kilbyTrimmedString("COMMIT_HASH"),
  desktopLanHostOverride: kilbyTrimmedString("DESKTOP_LAN_HOST"),
  desktopHttpsEndpointUrls: commaSeparatedStrings("DESKTOP_HTTPS_ENDPOINTS"),
  otlpTracesUrl: kilbyTrimmedString("OTLP_TRACES_URL"),
  otlpMetricsUrl: kilbyTrimmedString("OTLP_METRICS_URL"),
  otlpLogsUrl: kilbyTrimmedString("OTLP_LOGS_URL"),
  otlpExportIntervalMs: envConfig(Config.Int, "OTLP_EXPORT_INTERVAL_MS").pipe(
    Config.withDefault(10_000),
  ),
  otlpHeaders: envConfig((name) => Config.schema(OtlpHeadersFromString, name), "OTLP_HEADERS").pipe(
    Config.option,
  ),
  otlpProtocol: envConfig((name) => Config.schema(OtlpProtocol, name), "OTLP_PROTOCOL").pipe(
    Config.withDefault("http/json"),
  ),
  desktopLauncherPath: kilbyTrimmedString("DESKTOP_LAUNCHER_PATH"),
  appImagePath: trimmedString("APPIMAGE"),
  disableAutoUpdate: optionalBoolean("DISABLE_AUTO_UPDATE"),
  mockUpdates: optionalBoolean("DESKTOP_MOCK_UPDATES"),
  mockUpdateServerPort: envConfig(Config.Port, "DESKTOP_MOCK_UPDATE_SERVER_PORT").pipe(
    Config.withDefault(3000),
  ),
});

export const layerTest = (env: Readonly<Record<string, string | undefined>>) =>
  ConfigProvider.layer(ConfigProvider.fromEnv({ env: compactEnv(env) }));
