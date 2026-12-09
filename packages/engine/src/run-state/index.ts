// The run-state writes that the run, claims, merges and reconcile share (0004): phases and review
// rounds, the run slots and places with the pre-start caps, parks, questions and merge gates.

// The office's run slots, each story's worker and reviewer places and the run across review rounds
// (DIPO-142).
export {
  claimPlace,
  freeSlots,
  PICKUP_START,
  PLACE_NOTICES,
  PLACE_START_DEADLINE_MS,
  PLACE_TICK_MS,
  placeHolders,
  placeOfRole,
  placeOfRun,
  placeOfStart,
  Places,
  PLACES,
  PLACES_STEP,
  placeTaken,
  slotHolders,
  slotsFullText,
  START_KINDS,
  startOrder,
  waitForPlace,
  waitingStarts,
} from "./places";
export type { Place, PlacesDeps, PlaceStart, PlaceStarter, SlotUse, StartKind } from "./places";
export {
  endReviewPeriod,
  enterPhase,
  phaseAfterVerdict,
  reopen,
  reviewedInReview,
  stopAtInReview,
  waitsForReview,
} from "./rounds";
export type { ReopenFor, RoundKind } from "./rounds";
export { preStartEnding, reachedCaps } from "./pre-start-caps";
// The merge gates in front of a story PR's auto-merge (0002).
export {
  AUTORELEASE_LABEL,
  autoreleasePending,
  decideMergeGate,
  decideOnHandMerge,
  decideTestedMergeGates,
  HAND_MERGE_NOTE,
  waitLabelsOn,
  MERGE_GATE_KIND,
  mergeGate,
  mergeGatesOfRun,
  mergeGateSummary,
  mergeWaits,
  openMaintainerMergeGate,
  openMergeGate,
  overrideGateOf,
  overrideGateSummary,
  RELEASE_PATH_HOLD,
  releasePathList,
} from "./gates";
export type { HandMerge, MergeWait, StoredMergeGate } from "./gates";
// The questions a worker asks and the maintainer answers (0008, 0020).
export {
  closeQuestion,
  findQuestion,
  openParkQuestions,
  openQuestions,
  openQuestionViews,
  questionViewOf,
  storyQuestionViews,
  type QuestionClose,
  type StoredQuestion,
} from "./questions";
