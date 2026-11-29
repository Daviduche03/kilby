/**
 * The CAD worker entry, emitted as its own chunk next to the server bundle. It only re-exports the
 * job runner from `@kilby/cad`, because the parent and the worker must run the same code.
 */
export { runJob } from "@kilby/cad/worker";
export type { CadJob, CadOutcome } from "@kilby/cad/worker";
