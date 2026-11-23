// @effect-diagnostics nodeBuiltinImport:off - mirrors the POSIX joins the desktop uses before Electron is ready.
import * as NodePath from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as Option from "effect/Option";

import { resolveDesktopBaseDir, resolveDesktopStateDir } from "./DesktopStatePaths.ts";

const joinPath = NodePath.posix.join;
const home = "/home/user";
const current = joinPath(home, ".kilby");
const legacy = joinPath(home, ".t3");

const resolveWith = (input: {
  readonly t3Home?: Option.Option<string>;
  readonly existing?: ReadonlyArray<string>;
}) =>
  resolveDesktopBaseDir({
    homeDirectory: home,
    joinPath,
    t3Home: input.t3Home ?? Option.none(),
    pathExists: (target) => (input.existing ?? []).includes(target),
  });

describe("resolveDesktopBaseDir", () => {
  it("uses an explicit home even before it exists", () => {
    assert.equal(resolveWith({ t3Home: Option.some("/custom") }), "/custom");
  });

  it("prefers ~/.kilby when both homes exist", () => {
    assert.equal(resolveWith({ existing: [current, legacy] }), current);
  });

  it("adopts an existing ~/.t3 when ~/.kilby does not exist", () => {
    assert.equal(resolveWith({ existing: [legacy] }), legacy);
  });

  it("chooses ~/.kilby when neither home exists", () => {
    assert.equal(resolveWith({}), current);
  });

  it("keeps dev state in the chosen implicit home", () => {
    const baseDir = resolveWith({ existing: [legacy] });
    assert.equal(
      resolveDesktopStateDir({
        baseDir,
        isDevelopment: true,
        joinPath,
        t3Home: Option.none(),
      }),
      joinPath(legacy, "dev"),
    );
  });
});
