import * as Option from "effect/Option";

export type JoinPath = (first: string, ...segments: string[]) => string;

const DEFAULT_DESKTOP_HOME_DIR = ".kilby";
const LEGACY_DESKTOP_HOME_DIR = ".t3";

function normalizeConfiguredBaseDir(kilbyHome: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(kilbyHome)) {
    return Option.none();
  }
  const trimmed = kilbyHome.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

/**
 * Matches the server's home selection: an explicit home wins, then an existing
 * `~/.kilby`, then an existing `~/.t3` (adopted in place), otherwise `~/.kilby`.
 */
export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly kilbyHome: Option.Option<string>;
  readonly pathExists: (path: string) => boolean;
}): string {
  const configured = normalizeConfiguredBaseDir(input.kilbyHome);
  if (Option.isSome(configured)) {
    return configured.value;
  }
  const current = input.joinPath(input.homeDirectory, DEFAULT_DESKTOP_HOME_DIR);
  const legacy = input.joinPath(input.homeDirectory, LEGACY_DESKTOP_HOME_DIR);
  if (input.pathExists(current)) {
    return current;
  }
  if (input.pathExists(legacy)) {
    return legacy;
  }
  return current;
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly kilbyHome: Option.Option<string>;
}): string {
  const useDevSubdir =
    input.isDevelopment && Option.isNone(normalizeConfiguredBaseDir(input.kilbyHome));
  return input.joinPath(input.baseDir, useDevSubdir ? "dev" : "userdata");
}
