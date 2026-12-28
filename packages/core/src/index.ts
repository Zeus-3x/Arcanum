export {
  analyzeRoles,
  type Goal,
  type PartCount,
  type Role,
  type RoleAnalysis,
  type RoleCount,
  TAGS_IN_USE,
} from "./analysis/card-roles.ts";
export {
  barsTwoCardCombos,
  type ComboCards,
  type ComboPart,
  sortCombos,
} from "./analysis/combos.ts";
export type { ManaColor } from "./analysis/land-colors.ts";
export {
  analyzeMana,
  type ColorNeed,
  type ManaAnalysis,
} from "./analysis/mana.ts";
export {
  findProblems,
  type Problem,
  type ProblemCode,
} from "./analysis/problems.ts";
export {
  isThemeId,
  THEME_IDS,
  THEMES,
  type Theme,
  type ThemeId,
} from "./analysis/themes.ts";
export { type BuildResult, buildDeck } from "./build/build-deck.ts";
export { findWeakCards, type WeakCard } from "./build/find-weak-cards.ts";
export {
  COMBO,
  type GuideOption,
  type GuideResult,
  type GuideStep,
  guideBuild,
  LANDS,
  OPEN_SLOTS,
} from "./build/guide-build.ts";
export type { WeakReason } from "./build/judge-cards.ts";
export {
  type CommanderReason,
  type CommanderRequest,
  type CommanderSuggestion,
  type PlanLink,
  type SuggestedCommander,
  suggestCommanders,
} from "./build/suggest-commanders.ts";
export {
  type DeckNumbers,
  type Package,
  type PackageAim,
  suggestPackages,
} from "./build/suggest-packages.ts";
export {
  type Swap,
  type SwapResult,
  suggestSwaps,
} from "./build/suggest-swaps.ts";
export type {
  BuildInput,
  BuildReason,
  Candidate,
  WinningCombo,
} from "./build/workbench.ts";
export {
  type BuildCheck,
  type BuildLimits,
  type CardSupply,
  checkBuildRequest,
} from "./build-request.ts";
export { CsvError, writeCsv } from "./collection/csv.ts";
export {
  COLLECTION_COLUMNS,
  type CollectionColumn,
  type CollectionColumns,
  type CollectionFile,
  type CollectionRow,
  type Finish,
  type RowProblem,
  readCollection,
} from "./collection/read-collection.ts";
export { canBeCommander, canPair } from "./commander/commanders.ts";
export { BRACKETS } from "./commander/config.ts";
export type {
  Color,
  CommanderDeck,
  Issue,
  IssueCode,
  RulesCard,
  ValidationResult,
} from "./commander/types.ts";
export { validateCommanderDeck } from "./commander/validate.ts";
export {
  brokenConstraints,
  type CardConstraint,
  type Conflict,
  copiesOf,
  preflightConstraints,
  type Resolution,
} from "./constraints.ts";
export {
  type Decklist,
  type DecklistEntry,
  type DecklistSection,
  normalizeCardName,
  parseDecklist,
} from "./decklist.ts";
export { withCommanders, withCompanion, withCopies } from "./edit-deck.ts";
export {
  probabilityOfAtLeast,
  probabilityOfExactly,
} from "./hypergeometric.ts";
