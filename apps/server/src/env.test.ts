import * as Config from "effect/Config";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import { it as effectIt } from "@effect/vitest";
import { assert, it, vi } from "vite-plus/test";

import { envConfig, logLegacyEnvSettings, readEnvSetting } from "./env.ts";

const readWith = (env: Record<string, string>) =>
  envConfig(Config.String, "PORT").parse(ConfigProvider.fromEnv({ env }));

effectIt.effect("prefers the KILBY_ spelling when both are set", () =>
  Effect.gen(function* () {
    assert.equal(yield* readWith({ KILBY_PORT: "4000", T3CODE_PORT: "3000" }), "4000");
  }),
);

effectIt.effect("keeps reading the legacy T3CODE_ spelling", () =>
  Effect.gen(function* () {
    assert.equal(yield* readWith({ T3CODE_PORT: "3000" }), "3000");
  }),
);

it("reads settings with the same precedence", () => {
  assert.equal(readEnvSetting("HOME", { KILBY_HOME: "/a", T3CODE_HOME: "/b" }), "/a");
  assert.equal(readEnvSetting("HOME", { T3CODE_HOME: "/b" }), "/b");
  assert.equal(readEnvSetting("HOME", {}), undefined);
});

it("announces a legacy variable once, and not when the canonical name is set", () => {
  const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  try {
    logLegacyEnvSettings({ T3CODE_HOME: "/legacy", KILBY_HOME: "/current" });
    assert.equal(write.mock.calls.length, 0);

    logLegacyEnvSettings({ T3CODE_HOME: "/legacy" });
    logLegacyEnvSettings({ T3CODE_HOME: "/legacy" });
    assert.equal(write.mock.calls.length, 1);
    assert.include(String(write.mock.calls[0]?.[0]), "T3CODE_HOME");
    assert.include(String(write.mock.calls[0]?.[0]), "KILBY_HOME");
  } finally {
    write.mockRestore();
  }
});
