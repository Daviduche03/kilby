/** The pre-rename environment prefix. Supported indefinitely; KILBY_ wins when both are set. */
const LEGACY_ENV_PREFIX = "T3CODE_";

/**
 * Copies every legacy T3CODE_* variable into its KILBY_* name when the latter is unset, so a
 * process started from a shell that still exports the old names honours them. Dependency-free:
 * the CLI launcher runs this before the Effect graph loads.
 */
export const aliasLegacyEnv = (env: NodeJS.ProcessEnv = process.env): void => {
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith(LEGACY_ENV_PREFIX) || value === undefined) continue;
    const current = `KILBY_${key.slice(LEGACY_ENV_PREFIX.length)}`;
    if (env[current] === undefined) env[current] = value;
  }
};
