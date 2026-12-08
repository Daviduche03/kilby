// @effect-diagnostics nodeBuiltinImport:off - mirrors the POSIX joins the desktop uses before Electron is ready.
import * as NodePath from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as Option from "effect/Option";

import { resolveDesktopBaseDir, resolveDesktopStateDir } from "./DesktopStatePaths.ts";

const joinPath = NodePath.posix.join;
const home = "/home/user";

describe("resolveDesktopBaseDir", () => {
  it("uses an explicit home even before it exists", () => {
    assert.equal(
      resolveDesktopBaseDir({
        homeDirectory: home,
        joinPath,
        t3Home: Option.some("/custom"),
      }),
      "/custom",
    );
  });

  it("uses ~/.kilby when no home is configured", () => {
    assert.equal(
      resolveDesktopBaseDir({
        homeDirectory: home,
        joinPath,
        t3Home: Option.none(),
      }),
      joinPath(home, ".kilby"),
    );
  });

  it("keeps dev state in the chosen implicit home", () => {
    const baseDir = joinPath(home, ".kilby");
    assert.equal(
      resolveDesktopStateDir({
        baseDir,
        isDevelopment: true,
        joinPath,
        t3Home: Option.none(),
      }),
      joinPath(baseDir, "dev"),
    );
  });
});
