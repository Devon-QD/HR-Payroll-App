/**
 * Server APIs for leave category pipeline policy (runtime + settings UI).
 *
 * Prefer importing named helpers from this module (or the underlying files)
 * rather than inventing a separate BPM store.
 *
 * Submit-time resolution (employee profile → position default → org):
 * `resolveLeaveCategoryPipelineForEmployee` /
 * `snapshotLeaveCategoryPipelineForEmployee`.
 */

export {
  getLeaveCategoryPipeline,
  getLeaveCategoryPipelines,
  loadLeaveCategoryPipelines,
  snapshotLeaveCategoryPipelineForOrg,
  type LeaveCategoryPipelinesLoad,
} from "@/src/modules/hr/data/get-leave-category-pipeline";

export {
  resolveLeaveCategoryPipelineForEmployee,
  snapshotLeaveCategoryPipelineForEmployee,
} from "@/src/modules/hr/data/resolve-leave-workflow-pipeline";

export {
  backfillLeaveCategoryPipelinesIfNeeded,
  saveLeaveCategoryPipelines,
  type SaveLeaveCategoryPipelinesResult,
} from "@/src/modules/hr/services/save-leave-category-pipelines";
