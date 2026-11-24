import type { PullRequestChangeBreakdown } from "@kilby/contracts";
import { summarizeChangedFiles } from "@kilby/shared/changedFileKind";
import type { ProviderFileStats } from "@kilby/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
