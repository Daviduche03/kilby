// @effect-diagnostics nodeBuiltinImport:off -- copies the viewer's files from node_modules before any Effect runtime.
/**
 * Copies the circuit viewer into the web public folder on dev and build:
 * `@tscircuit/runframe`'s standalone build, manifold-3d, and a manifest that lets
 * a later run skip the work. `pnpm --filter @t3tools/web sync:tscircuit-viewer`
 * runs it by hand; the three generated files are gitignored.
 */
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import type { Plugin } from "vite-plus";

const RUNFRAME_FILE = "runframe.min.js";
const ASSETS_FILE = "viewer-assets.js";
const MANIFEST_FILE = "viewer-manifest.json";
const VIEWER_SUBDIR = "tscircuit-viewer";

/** What `viewer-assets.js` carries, and what built it. */
interface ViewerAssets {
  readonly versions: {
    readonly runframe: string;
    readonly eval: string | null;
    readonly manifold: string;
  };
  readonly manifoldJs: string;
  readonly manifoldWasmBase64: string;
}

/** The file a later run compares against, to know the output is already current. */
type ViewerManifest = ViewerAssets["versions"];

interface PackageLocation {
  readonly directory: string;
  readonly entry: string;
  readonly manifest: { readonly version?: string };
}

function locate(name: string, entry: string, from: string): PackageLocation {
  const require = NodeModule.createRequire(from);
  const entryPath = require.resolve(entry);
  let directory = NodePath.dirname(entryPath);
  for (;;) {
    const manifestPath = NodePath.join(directory, "package.json");
    if (NodeFS.existsSync(manifestPath)) {
      const manifest = JSON.parse(NodeFS.readFileSync(manifestPath, "utf8")) as {
        name?: string;
        version?: string;
      };
      if (manifest.name === name) return { directory, entry: entryPath, manifest };
    }
    const parent = NodePath.dirname(directory);
    if (parent === directory) throw new Error(`Could not find the root of ${name} from ${entry}`);
    directory = parent;
  }
}

/** RunFrame says the tab to show, and reports its renders, only in this mode. */
function assertBundledCapabilities(bundle: string, version: string): void {
  if (bundle.includes("runframe_capabilities") && bundle.includes("runframe_ready_to_receive")) {
    return;
  }
  throw new Error(
    `@tscircuit/runframe ${version} cannot be used as the circuit viewer: its standalone build no longer takes props from the parent page.`,
  );
}

const readManifest = (path: string): ViewerManifest | null => {
  try {
    return JSON.parse(NodeFS.readFileSync(path, "utf8")) as ViewerManifest;
  } catch {
    return null;
  }
};

const writeAtomically = (path: string, write: (partial: string) => void): void => {
  const partial = `${path}.partial`;
  write(partial);
  NodeFS.renameSync(partial, path);
};

const sameManifest = (a: ViewerManifest | null, b: ViewerManifest): boolean =>
  a !== null && a.runframe === b.runframe && a.eval === b.eval && a.manifold === b.manifold;

/** Writes the viewer's files, unless the ones already there were built from these packages. */
function syncTscircuitViewer(
  options: { readonly publicDir?: string; readonly force?: boolean } = {},
): ViewerManifest {
  // Vite loads this module from its bundled config, so the plugin passes the app's
  // real public folder; the default is for `node vite/tscircuitViewer.ts`.
  const publicDir = options.publicDir ?? NodePath.join(import.meta.dirname, "..", "public");
  const viewerDir = NodePath.join(publicDir, VIEWER_SUBDIR);
  // Resolve packages as the web app does, wherever Vite put the config's temp file.
  const resolveFrom = NodePath.join(publicDir, "__tscircuit_viewer__.js");
  const runframe = locate("@tscircuit/runframe", "@tscircuit/runframe/standalone", resolveFrom);
  const manifold = locate("manifold-3d", "manifold-3d/manifold.js", resolveFrom);
  const runframeVersion = runframe.manifest.version;
  if (runframeVersion === undefined) throw new Error("@tscircuit/runframe has no version");
  const manifoldVersion = manifold.manifest.version;
  if (manifoldVersion === undefined) throw new Error("manifold-3d has no version");

  const runframePackage = JSON.parse(
    NodeFS.readFileSync(NodePath.join(runframe.directory, "package.json"), "utf8"),
  ) as { dependencies?: Record<string, string> };
  const versions: ViewerManifest = {
    runframe: runframeVersion,
    // RunFrame's worker is built from this dependency. The frame names it so RunFrame need not ask a CDN which is newest.
    eval: (runframePackage.dependencies?.["@tscircuit/eval"] ?? "").replace(/^[^0-9]+/, "") || null,
    manifold: manifoldVersion,
  };

  const manifestPath = NodePath.join(viewerDir, MANIFEST_FILE);
  const runframePath = NodePath.join(viewerDir, RUNFRAME_FILE);
  const assetsPath = NodePath.join(viewerDir, ASSETS_FILE);
  if (
    options.force !== true &&
    sameManifest(readManifest(manifestPath), versions) &&
    NodeFS.existsSync(runframePath) &&
    NodeFS.existsSync(assetsPath)
  ) {
    return versions;
  }

  const runframeSource = runframe.entry;
  const bundle = NodeFS.readFileSync(runframeSource, "utf8");
  assertBundledCapabilities(bundle, runframeVersion);

  const assets: ViewerAssets = {
    versions,
    manifoldJs: NodeFS.readFileSync(NodePath.join(manifold.directory, "manifold.js"), "utf8"),
    manifoldWasmBase64: NodeFS.readFileSync(
      NodePath.join(manifold.directory, "manifold.wasm"),
    ).toString("base64"),
  };

  NodeFS.mkdirSync(viewerDir, { recursive: true });
  writeAtomically(runframePath, (partial) => NodeFS.writeFileSync(partial, bundle));
  writeAtomically(assetsPath, (partial) =>
    NodeFS.writeFileSync(partial, `self.TSCIRCUIT_VIEWER_ASSETS = ${JSON.stringify(assets)};\n`),
  );
  writeAtomically(manifestPath, (partial) =>
    NodeFS.writeFileSync(partial, `${JSON.stringify(versions, null, 2)}\n`),
  );
  console.log(
    `[tscircuit-viewer] bundled RunFrame ${runframeVersion} and manifold-3d ${manifoldVersion}`,
  );
  return versions;
}

/** Runs before dev serves and before a build copies the public folder. */
export function tscircuitViewerPlugin(): Plugin {
  let publicDir: string | undefined;
  return {
    name: "t3code:tscircuit-viewer",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    buildStart() {
      // No test reads these files; generating 34 MB for every test run is waste.
      if (process.env.VITEST) return;
      syncTscircuitViewer(publicDir === undefined ? {} : { publicDir });
    },
  };
}

// `node vite/tscircuitViewer.ts`; Vite loads this module too, with its own argv.
if (
  process.argv[1] !== undefined &&
  NodePath.resolve(process.argv[1]) === NodeURL.fileURLToPath(import.meta.url)
) {
  syncTscircuitViewer({ force: process.argv.includes("--force") });
}
