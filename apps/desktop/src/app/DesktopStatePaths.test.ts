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
        kilbyHome: Option.some("/custom"),
        pathExists: () => false,
      }),
      "/custom",
    );
  });

  it("uses ~/.kilby when no home is configured", () => {
    assert.equal(
      resolveDesktopBaseDir({
        homeDirectory: home,
        joinPath,
        kilbyHome: Option.none(),
        pathExists: () => false,
      }),
      joinPath(home, ".kilby"),
    );
  });

  it("adopts an existing legacy ~/.t3 home in place", () => {
    assert.equal(
      resolveDesktopBaseDir({
        homeDirectory: home,
        joinPath,
        kilbyHome: Option.none(),
        pathExists: (target) => target === joinPath(home, ".t3"),
      }),
      joinPath(home, ".t3"),
    );
  });

  it("keeps dev state in the chosen implicit home", () => {
    const baseDir = joinPath(home, ".kilby");
    assert.equal(
      resolveDesktopStateDir({
        baseDir,
        isDevelopment: true,
        joinPath,
        kilbyHome: Option.none(),
      }),
      joinPath(baseDir, "dev"),
    );
  });
});
