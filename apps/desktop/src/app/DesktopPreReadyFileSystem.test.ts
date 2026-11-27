import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@kilby/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";

import * as DesktopPreReadyFileSystem from "./DesktopPreReadyFileSystem.ts";

it.layer(NodeServices.layer)("DesktopPreReadyFileSystem", (it) => {
  it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32" || process.getuid?.() === 0)(
    "surfaces unreadable files instead of swallowing them",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "kilby-pre-ready-fs-" });
        const file = `${root}/settings.json`;
        yield* fileSystem.writeFileString(file, "{}");
        yield* fileSystem.chmod(file, 0o000);
        yield* Effect.addFinalizer(() => fileSystem.chmod(file, 0o600).pipe(Effect.orDie));

        const exit = yield* Effect.exit(DesktopPreReadyFileSystem.make.readFileString(file));

        assert.isTrue(Exit.isFailure(exit));
      }),
  );
});
