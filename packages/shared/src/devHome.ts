/** Worktrees use isolated dev state; ambient KILBY_HOME could otherwise select the live userdata database. */

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

// Match worktrees/<name>; bare repos and GIT_COMMON_DIR need not use a directory named .git.
const pointsAtLinkedWorktree = (gitFileContents: string, path: Path.Path): boolean => {
  const gitdir = gitFileContents
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("gitdir:"))
    ?.slice("gitdir:".length)
    .trim();
  if (gitdir === undefined || gitdir.length === 0) {
    return false;
  }
  const segments = path
    .normalize(gitdir.replaceAll("\\", "/"))
    .split(/[/\\]/)
    .filter((segment) => segment.length > 0);
  return segments.length >= 3 && segments.at(-2) === "worktrees";
};

export const resolveGitWorktreePath = Effect.fn("devHome.resolveGitWorktreePath")(function* (
  cwd: string,
): Effect.fn.Return<string | undefined, never, FileSystem.FileSystem | Path.Path> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  let directory = path.resolve(cwd);
  for (;;) {
    const gitPath = path.join(directory, ".git");
    const info = yield* fileSystem.stat(gitPath).pipe(Effect.option);
    if (Option.isSome(info)) {
      if (info.value.type !== "File") {
        return undefined;
      }
      const contents = yield* fileSystem
        .readFileString(gitPath)
        .pipe(Effect.orElseSucceed(() => ""));
      return pointsAtLinkedWorktree(contents, path) ? directory : undefined;
    }
    const parent = path.dirname(directory);
    if (parent === directory) {
      return undefined;
    }
    directory = parent;
  }
});

/**
 * A worktree's gitignored dev state, `.kilby` when it holds state, else `.t3`.
 * Setup markers live in `.t3` for every worktree, so only actual dev/userdata state
 * keeps a worktree on the legacy name; a fresh worktree starts in `.kilby`.
 */
export const resolveWorktreeDevHome = Effect.fn("devHome.resolveWorktreeDevHome")(function* (
  cwd: string,
): Effect.fn.Return<string | undefined, never, FileSystem.FileSystem | Path.Path> {
  const worktreePath = yield* resolveGitWorktreePath(cwd);
  if (worktreePath === undefined) {
    return undefined;
  }
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const current = path.join(worktreePath, ".kilby");
  const legacy = path.join(worktreePath, ".t3");
  const resolveMaybe = (value: string) => path.resolve(value);
  const cwdPath = resolveMaybe(cwd);
  const inside = (directory: string) =>
    cwdPath === directory || cwdPath.startsWith(`${directory}${path.sep}`);
  const exists = (target: string) =>
    fileSystem.exists(target).pipe(Effect.orElseSucceed(() => false));

  // A caller already pointed at one of the homes (storage cleanup asks about its base dir).
  if (inside(current)) {
    return current;
  }
  if (inside(legacy)) {
    return legacy;
  }
  if (yield* exists(current)) {
    return current;
  }
  if ((yield* exists(path.join(legacy, "userdata"))) || (yield* exists(path.join(legacy, "dev")))) {
    return legacy;
  }
  return current;
});
