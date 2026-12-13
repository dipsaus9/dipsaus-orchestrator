// One real box per story (0008): the box interface and its Apple
// `container` backend, the box image built from the office config (DIPO-266) in a build box
// (DIPO-281), the box firewall (DIPO-281), and the office package cache (DIPO-267).

export {
  BOX_FIREWALL_CAPABILITY,
  BOX_KEEPALIVE,
  BOX_NETWORK_LABEL_VALUE,
  BOX_NETWORK_NAME,
  checkedBoxName,
  commitArgs,
  copyInArgs,
  copyOutArgs,
  createArgs,
  deleteArgs,
  execArgs,
  exportArgs,
  imageDeleteArgs,
  imageInspectArgs,
  imagePullArgs,
  isBuildBox,
  isBuildBoxRunId,
  listArgs,
  networkCreateArgs,
  networkListArgs,
  startArgs,
  statsArgs,
  stopArgs,
  systemStatusArgs,
  TEST_SHELL_COMMAND,
  testShellArgs,
  versionArgs,
} from "./apple-args";
export type { CreateInput, ExecInput, HostResources } from "./apple-args";
export {
  APPLE_CONTAINER_BACKEND_ID,
  AppleContainerBoxes,
  answersTheMac,
  boxMemory,
  compareVersions as compareContainerVersions,
  dipoBoxes,
  findNetwork,
  MIN_CONTAINER_VERSION,
  parseContainerVersion,
  saysNotRunning,
  systemHostResources,
} from "./apple-container";
export type { AppleContainerDeps, BoxNetworkFound } from "./apple-container";
export {
  BOX_BUILD_CA_FILE,
  BOX_BUILD_TIMEOUT_MS,
  BOX_CALL_TIMEOUT_MS,
  BOX_IMAGE_REPOSITORY,
  BOX_LABEL,
  BOX_NAME_PREFIX,
  BOX_PACKAGE_CACHE_PATH,
  BOX_PULL_TIMEOUT_MS,
  BoxError,
  BUILD_BOX_RUN_PREFIX,
  CHECK_BOX_RUN_PREFIX,
  TEST_BOX_RUN_PREFIX,
  boxName,
  isBoxTimedOut,
  runIdOfBox,
} from "./port";
export type {
  BoxCallOptions,
  BoxCheck,
  BoxClientCommand,
  BoxExecOptions,
  BoxExecResult,
  BoxInfo,
  BoxMemory,
  BoxNetwork,
  BoxNetworkMode,
  BoxPort,
  BoxProcess,
  BoxSpec,
  BoxState,
} from "./port";
export {
  BOX_PNPM_STORE,
  boxCacheEnv,
  boxCachePrepare,
  boxCacheInstall,
  CACHE_LOCKFILES,
  cacheSkipReason,
  checkCopiedTree,
  createBoxWithPackageCache,
  ensurePackageCache,
  FILL_ARCHIVE,
  FILL_BOX_DIR,
  FILL_BOX_RUN_PREFIX,
  fillInstall,
  lockfileHash,
  managerVersion,
  officePackageCacheRoot,
  PACKAGE_CACHE_COPY_TIMEOUT_MS,
  PACKAGE_CACHE_DIR,
  PACKAGE_CACHE_FILL_TIMEOUT_MS,
  PACKAGE_CACHE_FORMAT,
  PACKAGE_CACHE_MAX_MANIFESTS,
  PACKAGE_CACHE_STAMP,
  packageCacheKey,
  readBaseLockfile,
  resolvePackageCacheMount,
} from "./cache";
export type {
  BoxCacheInstall,
  BoxWithCacheRequest,
  FillBoxes,
  FillCleanupFailure,
  FillInstall,
  FillRoute,
  PackageCache,
  PackageCacheEvent,
  PackageCacheImage,
  PackageCacheRequest,
  PackageCacheStamp,
} from "./cache";
export {
  CACHE_ARCHIVE_LIMITS,
  CACHE_ARCHIVE_RULES,
  extractArchive,
  extractCacheArchive,
  streamCacheArchive,
  streamFromBox,
} from "./cache-extract";
export type {
  ArchiveLink,
  ArchiveRules,
  BoxStream,
  BoxStreamFailure,
  CacheArchiveLimits,
  CacheArchiveStream,
  ExtractedArchive,
} from "./cache-extract";
export {
  checkFillInput,
  isBunRegistry,
  isPnpmVersion,
  isProjectGlob,
  isProjectPath,
  isRegistrySpec,
  isRegistryTarball,
  withoutTrailingCommas,
} from "./cache-input";
export type { BaseLockfile, CacheManager, ProjectFile } from "./cache-input";
export {
  BOX_DEFAULTS,
  BOX_IMAGE_ENV,
  boxBuildScripts,
  boxImageTag,
  BUILD_BOOTSTRAP_SCRIPT,
  BUILD_DIR_IN_BOX,
  BUILD_PROXY_ENV,
  BUILD_STEPS_SCRIPT,
  checkImageDescription,
  describeBox,
  NODE_TARBALL_SHA256,
  readBaseBox,
  readBaseBoxSection,
} from "./image";
export type {
  BaseBox,
  BaseBoxSection,
  BoxBuildScripts,
  BoxDescription,
  BoxFileEntry,
  BoxImageDescription,
  BoxToolchain,
  NodeArch,
  NodeSha256,
} from "./image";
export {
  BOX_PLACEHOLDER_API_KEY,
  boxModelEnvironment,
  checkListenAddress,
  createModelProxyHandler,
  DROPPED_REQUEST_HEADERS,
  isModelRequest,
  MODEL_METHOD,
  MODEL_PATHS,
  MODEL_PROXY_MAX_BODY_BYTES,
  MODEL_UPSTREAM,
  OAUTH_BETA,
  proxyUrl,
  startModelProxy,
  upstreamHeaders,
  withOauthBeta,
} from "./model-proxy";
export type {
  BoxModelEnvironment,
  ListenHttp,
  ListeningHttp,
  ModelProxyDeps,
  ModelProxyHandlerOptions,
  RunningModelProxy,
  UpstreamFetch,
} from "./model-proxy";
export {
  findTokenArgs,
  isTokenShaped,
  readBoxToken,
  SECURITY_CLI,
  SECURITY_ITEM_NOT_FOUND,
  SecretToken,
  storeBoxToken,
  storeTokenArgs,
  TOKEN_KEYCHAIN_ACCOUNT,
  TOKEN_KEYCHAIN_LABEL,
  TOKEN_KEYCHAIN_SERVICE,
  TOKEN_READ_TIMEOUT_MS,
  TOKEN_REDACTED,
} from "./token";
export type {
  SpawnInteractive,
  TokenMatcher,
  TokenReadDeps,
  TokenScanner,
  TokenStoreDeps,
  TokenStoreResult,
} from "./token";
export {
  BOX_TOKEN_CHECK,
  checkBoxAfterRun,
  checkBoxForToken,
  sweepTokenCheckLeftovers,
  TAR_HEADER_BYTES,
  TOKEN_CHECK_DIR_PREFIX,
  TOKEN_CHECK_ENV_COMMAND,
  TOKEN_CHECK_EXPORT_FILE,
  TOKEN_CHECK_EXPORT_TIMEOUT_MS,
  tokenCheckFailure,
} from "./token-check";
export type { BoxTokenCheck, TokenCheckDeps, TokenFoundIn, TokenHoldDeps } from "./token-check";
export { BUILD_ERROR_LINES, ensureBoxImage, ensureSafeChainImage } from "./build-box";
export type {
  BoxImageDeps,
  BoxImageResult,
  BuildBoxes,
  BuildCleanupFailure,
  BuildRoute,
} from "./build-box";
export {
  BOX_NET_TOOLS_DIR,
  BOX_NET_TOOLS_PATH,
  BOX_USER_GID,
  BOX_USER_UID,
  boundingSet,
  BUILD_ROOT_CAPABILITIES,
  buildRootStepCommand,
  checkFirewallListing,
  CONTAINED_KEEPALIVE,
  containedCommand,
  ROOT_STEP_CAPABILITIES,
  rootStepCommand,
  USER_CAPABILITIES,
  firewallCommand,
  firewallListCommand,
  firewallRules,
  isFirewallCommand,
  NET_TOOLS,
  NET_TOOLS_FILES,
  netToolCommand,
  netToolsDir,
  resolveNetToolsMount,
  uncontained,
} from "./firewall";
export type { BoxFirewall, NetTool } from "./firewall";
export {
  BOX_NPM_PREFIX,
  BOX_STAGE_ROOT,
  BOX_USER_ENV,
  BOX_USER_HOME,
  BOX_USER_NAME,
  copyInAsUser,
  isRootStep,
} from "./user";
export {
  BOX_DIPO_DIR,
  BOX_WORKDIR,
  CODE_STAGE_PREFIX,
  packFolder,
  stageBoxCode,
  SYSTEM_TAR,
  UNPACK_TIMEOUT_MS,
} from "./code";
export type { BoxCodeDeps, BoxCodeRequest, SkippedBoxFile, StagedBoxCode } from "./code";
export {
  BOX_TOKEN_HOLD_FILE,
  BOX_TOKEN_LIFTED_BY,
  boxTokenHoldPath,
  boxTokenStickyPauses,
  clearBoxTokenHold,
  readBoxTokenHold,
  writeBoxTokenHold,
} from "./token-hold";
export {
  BOX_CA_FILE,
  BOX_FILES_STAGE_PREFIX,
  BOX_INDEX_DIR,
  BOX_RUN_FILE,
  BOX_SYSTEM_FILE,
  BOX_WAITING,
  BoxWorkers,
  readBoxRun,
} from "./workers";
export type {
  BoxCacheUse,
  BoxEnded,
  BoxPresence,
  BoxPassOptions,
  BoxRest,
  BoxFinish,
  BoxMade,
  BoxPackageCacheDeps,
  BoxRunRecord,
  BoxSession,
  BoxWorkerInstall,
  BoxWorkersDeps,
  RouteBoxIds,
} from "./workers";
export {
  admittedUrl,
  BOX_LOCAL_HOST,
  BOX_PROXY_USER,
  BoxAdmissions,
  BoxWebRoute,
  checkAddress,
  proxyPassword,
  readClientHello,
  REGISTRY_OTHER_NAMES,
  REGISTRY_ZONES,
  registryRefusal,
  startBoxWebProxy,
  startSafeChainUpstreamProxy,
  systemInterfaceAddresses,
  TunnelInspector,
  WEB_PROXY_LIMITS,
} from "./web-proxy";
export type {
  BoxWebProxyDeps,
  BoxWebRouteStart,
  RunningBoxWebProxy,
  RunningBoxWebRoute,
  SafeChainTarget,
  WebProxyEvent,
} from "./web-proxy";
export {
  ecosystemOf,
  isCertificateBundle,
  SAFE_CHAIN_BOX_PORTS,
  SAFE_CHAIN_BOX_RUN_PREFIX,
  SAFE_CHAIN_NPM_HOSTS,
  SAFE_CHAIN_PYPI_HOSTS,
  SAFE_CHAIN_REGISTRY_HOSTS,
  SAFE_CHAIN_RELEASE,
  SAFE_CHAIN_TLS_PORT,
  SAFE_CHAIN_UPSTREAM_HOSTS,
  safeChainBuildPlan,
  safeChainImageTag,
} from "./safe-chain";
export { runSafeChainCheck, safeChainCheckProblem, startBoxWebRoute } from "./safe-chain-box";
export { connectToBox } from "./box-connect";
export {
  checkCopyComplete,
  REVIEW_BOX_RUN_PREFIX,
  REVIEW_CODE_DIR,
  REVIEW_ROOT,
  REVIEW_SESSION_DIR,
  reviewBoxName,
  ReviewCopyMismatchError,
  stageReviewCopy,
} from "./review-box";
export type { StagedReviewCopy } from "./review-box";
export type { BoxConnectTarget, BoxConnector } from "./box-connect";
export type {
  SafeChainBoxes,
  SafeChainBoxInfo,
  SafeChainRouteDeps,
  SafeChainRouteEvent,
} from "./safe-chain-box";
export {
  BoxDoor,
  cleanDoorText,
  DIPO_PART_PATH,
  DOOR_QUEUE,
  DOOR_RECORD_FILE,
  PART_MESSAGE_MAX_BYTES,
} from "./door";
export type { BoxDoorDeps, DoorPart, DoorRead, DoorRefusal, DoorRefused } from "./door";
export {
  BoxParts,
  blobId,
  comparePart,
  EXCLUDE_TAKES,
  inBoxExcludes,
  PART_ARCHIVE_LIMITS,
  PART_HITS,
  PART_FAILED,
  PART_NOTICES,
  PART_RECORD_FILE,
  PART_REFUSED,
  PART_STAGE_PREFIX,
  PART_STAGE_DIR,
  PART_STUCK_MIN_MS,
  PART_STUCK_READS,
  PART_STREAK_GAP_MS,
  PART_SUBJECT_MAX,
  PART_WAITING,
  partArchiveCommand,
  partCommitMessage,
  partPark,
  partStageRoot,
  partStuckText,
  partSubject,
  partUnstuckText,
  protectedDetail,
  protectedHits,
  refusedDetail,
  secretDetail,
  secretHits,
  sweepPartStages,
} from "./parts";
export type {
  BoxPartsDeps,
  PartChange,
  PartFile,
  PartNotice,
  PartOutcome,
  PartPark,
  PartRun,
  TreeEntry,
} from "./parts";
export { PROTECTED_TEXT, protectedKind } from "../story-store/protected";
export type { ProtectedKind } from "../story-store/protected";
export { ignoreFileDir, IgnoreRules } from "./ignore";
export type { IgnoreFile } from "./ignore";
export {
  BoxCollisions,
  COLLISION_NOTICES,
  COLLISION_POLL_MS,
  CONFLICT_MARKER,
  conflictFeedbackItem,
  findOverlaps,
  markersAt,
  overlappingPaths,
  pathsOverlap,
  storyChangedFiles,
} from "./collisions";
export type {
  BoxCollisionsDeps,
  CatchUpFound,
  CatchUpMerged,
  CollisionNotice,
  ConflictFile,
  StoryChanges,
  StoryOverlap,
  SyncOutcome,
} from "./collisions";
export {
  BOX_INSTALL_MINUTES_DEFAULT,
  BOX_LIFETIME_NOTICES,
  boxInstallInput,
  BoxLifetime,
  boxEndedOf,
  boxPrepareFailedText,
  boxRebuiltText,
  boxRunState,
  boxTreeChangedText,
  boxVerifyInput,
  BOX_VERIFY_MINUTES_DEFAULT,
  DELIVERED_INDEX_PREFIX,
  deliveredCode,
} from "./lifetime";
export type {
  BoxEnsured,
  BoxLifetimeDeps,
  BoxMadeOutcome,
  BoxRunFacts,
  BoxRunState,
  CacheSkipped,
  DeliveredCode,
  RunBoxes,
  RunBoxRequest,
} from "./lifetime";
// The chat's check box and its port (DIPO-590, 0025).
export { CheckBoxes, checkScripts, testCommands } from "./check-box";
export type { CheckBoxesDeps, CheckOffice, CheckScripts } from "./check-box";
export { CHECK_FILE_MAX, CHECK_NAMES, CHECK_TEST_MINUTES, checkRefusal } from "./check-port";
export type { CheckName, CheckOutcome, CheckPort, CheckRequest, CheckStarted } from "./check-port";
export { BOX_VERIFY_OUTPUT_TAIL, boxFolderOf, runBoxVerify } from "./verify";
export type { BoxVerifyRequest, BoxVerifyResult } from "./verify";
// The test box of a story's pushed head and its forwarder on the Mac (DIPO-309).
export {
  FORWARDER_HOST,
  FORWARDER_MAX_CONNECTIONS,
  startForwarder,
  systemReach,
} from "./forwarder";
export type { ForwardTarget, RunningForwarder, StartForwarder } from "./forwarder";
export {
  firstDevUrl,
  relayCommand,
  TEST_DEV_START_MINUTES_DEFAULT,
  TestBoxError,
  TestBoxes,
  testUrl,
} from "./test-box";
export type {
  TestBoxesDeps,
  TestBoxRequest,
  TestBoxRunning,
  TestBoxScript,
  TestBoxTarget,
} from "./test-box";
export { type BoxGoneWhy, boxGoneText } from "./content";
