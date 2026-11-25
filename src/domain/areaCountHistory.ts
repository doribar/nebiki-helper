import type {
  ActualWeekdayGroup,
  ActualWeekdayLabel,
  AreaCountEvaluation,
  AreaCountEvaluationSource,
  AreaId,
  AreaJudge,
  AreaRateAdjustment,
  DemandCycle,
  DiscountTime,
  HumanEvaluationDetails,
  HolidayBeforeNormalWeekdayReference,
  OrdinaryWeekdayReference,
  WeekdayBaseLabel,
} from "./types";
import { normalizeDemandCycle } from "./demandCycle.ts";
import {
  addDaysToDateString,
  getNextHolidayWeekdayReference,
  isDayBeforeJapaneseHoliday,
  isHolidayBeforeNormalWeekday,
  isJapaneseHolidayOrObserved,
  isLongHolidayMiddle,
  isNormalWeekday,
  isThreeDayHolidayMiddle,
} from "./japaneseHoliday.ts";
import { normalizeHumanEvaluationDetails } from "./humanEvaluation.ts";
import { isObonDate, supportsObonCalendarRule } from "./obon.ts";
import {
  normalizeAnalysisCalendarContext,
  normalizeAnalysisWeatherContext,
  normalizeHolidayBeforeNormalWeekdayReference,
  normalizeOrdinaryWeekdayReference,
} from "./analysisMetadata.ts";
import type {
  AnalysisCalendarContext,
  AnalysisWeatherContext,
} from "./analysisMetadata.ts";

export type AreaCountDiscountTime = DiscountTime;

export type AreaCountComparisonMode =
  | "weekday"
  | "fallback_group"
  | "three_day_holiday_middle"
  | "holiday_before_normal_weekday";

export const AREA_COUNT_DECISION_RULE_VERSION = "area_count_median_v1" as const;

export type AreaCountDecisionBasis = {
  ruleVersion: typeof AREA_COUNT_DECISION_RULE_VERSION;
  demandCycle?: DemandCycle;
  evaluationSource?: AreaCountEvaluationSource;
  recommendationStatus: AreaCountRecommendation["status"];
  actualWeekday?: ActualWeekdayLabel;
  actualWeekdayGroup?: ActualWeekdayGroup;
  /** Captured fallback membership when a special calendar label is ambiguous. */
  comparisonWeekdayGroup?: ActualWeekdayGroup;
  comparisonMode?: AreaCountComparisonMode;
  nextHolidayWeekdayReference?: OrdinaryWeekdayReference;
  threeDayHolidayMiddleReference?: AreaCountRecommendation["threeDayHolidayMiddleReference"];
  holidayBeforeNormalWeekdayReference?: HolidayBeforeNormalWeekdayReference;
  sampleSize: number;
  requiredSampleSize: number;
  medianCount?: number;
  shortMedianCount?: number;
  longMedianCount?: number;
  shortSampleSize?: number;
  longSampleSize?: number;
  medianDownGuardApplied?: boolean;
  smallDifferenceThreshold?: number;
  largeDifferenceThreshold?: number;
  lowerLargeThreshold?: number;
  lowerSmallThreshold?: number;
  upperSmallThreshold?: number;
  upperLargeThreshold?: number;
  baseEvaluation?: AreaCountEvaluation;
  finalEvaluation?: AreaCountEvaluation;
  areaRateAdjustment?: AreaRateAdjustment;
  decreaseAdjustment?: {
    /** Missing preserves the automatic-correction meaning of legacy evidence. */
    mode?: "reference_only_v1";
    /** New reference comparisons never alter the residual-count evaluation. */
    applied?: false;
    canUse: boolean;
    sampleSize: number;
    requiredSampleSize: number;
    previousDiscountTime?: AreaCountDiscountTime;
    previousCount?: number;
    currentDecreaseRate?: number;
    medianDecreaseRate?: number;
    direction: DecreaseAdjustmentDirection;
    /** Legacy cancellation evidence, retained without changing saved adoption. */
    suppressed?: boolean;
    suppressionReason?: "additional_production";
  };
};

export type AreaCountRecord = {
  dataSchemaVersion?: number;
  appVersion?: string;
  buildId?: string;
  demandCycle?: DemandCycle;
  date: string;
  sessionStartedAt: string;
  recordedAt: string;
  areaId: AreaId;
  discountTime: AreaCountDiscountTime;
  /** legacy: 旧版の比較キー。 */
  weekdayBase?: WeekdayBaseLabel;
  /** 新しい比較キー。実際の曜日ごとの履歴を優先して使う。 */
  actualWeekday?: ActualWeekdayLabel;
  /** 旧互換の保存分類。実際に採用した比較グループはdecisionBasisへ記録する。 */
  actualWeekdayGroup: ActualWeekdayGroup;
  calendarContext?: AnalysisCalendarContext;
  analysisWeatherContext?: AnalysisWeatherContext;
  count: number;
  /** 手動で選んだ5段階のエリア判定。自動判定時は保存しない。 */
  userJudge?: AreaCountEvaluation;
  /** 人間の1〜9段階の生判断。値引用の5段階へ解決した値で上書きしない。 */
  humanEvaluationDetails?: HumanEvaluationDetails;
  suggestedEvaluation?: AreaCountEvaluation;
  areaRateAdjustment?: AreaRateAdjustment;
  /** 判定元が手動か履歴中央値かを明示する。 */
  evaluationSource?: AreaCountEvaluationSource;
  /** 判定時点の中央値・閾値・減り方補正を、後から検証できる形で保存する。 */
  decisionBasis?: AreaCountDecisionBasis;
  comfortPoint?: number;
};

type DecreaseAdjustmentDirection = "more_many" | "more_few" | "none";

type DecreaseRecommendation = {
  mode?: "reference_only_v1";
  applied?: false;
  canUse: boolean;
  sampleSize: number;
  requiredSampleSize: number;
  previousDiscountTime?: AreaCountDiscountTime;
  previousCount?: number;
  currentDecreaseRate?: number;
  medianDecreaseRate?: number;
  direction: DecreaseAdjustmentDirection;
  detailLines: string[];
};

export type AreaCountRecommendation = {
  status: "disabled" | "insufficient" | "ready";
  demandCycle: DemandCycle;
  count: number;
  sampleSize: number;
  requiredSampleSize: number;
  matchedRecords: AreaCountRecord[];
  actualWeekday?: ActualWeekdayLabel;
  actualWeekdayGroup?: ActualWeekdayGroup;
  comparisonWeekdayGroup?: ActualWeekdayGroup;
  comparisonMode?: AreaCountComparisonMode;
  nextHolidayWeekdayReference?: OrdinaryWeekdayReference;
  holidayBeforeNormalWeekdayReference?: HolidayBeforeNormalWeekdayReference;
  threeDayHolidayMiddleReference?: {
    /** Legacy 火木日 evidence; never reused for the current 日月火 group. */
    fireThursdaySundaySampleSize?: number;
    fridaySaturdaySampleSize?: number;
    fireThursdaySundayMedianCount?: number;
    /** Missing keeps the original 火木日 interpretation of saved evidence. */
    sundayFallbackWeekdayGroup?: "日月火";
    sundayMondayTuesdaySampleSize?: number;
    sundayMondayTuesdayMedianCount?: number;
    fridaySaturdayMedianCount?: number;
    /** For the standalone Friday side. Missing preserves the old 金土 basis. */
    fridayReference?: OrdinaryWeekdayReference;
    adoptedSource: "both" | "日" | "火木日" | "日月火" | "金" | "金土" | "none";
    /** Captured only for the Sunday-first rule; missing keeps legacy evidence. */
    sundayReference?: {
      source: "weekday" | "fallback_group";
      adopted: boolean;
      weekdaySampleSize: number;
      sampleSize: number;
      shortSampleSize: number;
      longSampleSize: number;
      medianCount?: number;
      shortMedianCount?: number;
      longMedianCount?: number;
      medianDownGuardApplied?: boolean;
      fallbackReason?: "insufficient_sunday_history";
    };
  };
  medianCount?: number;
  shortMedianCount?: number;
  longMedianCount?: number;
  shortSampleSize?: number;
  longSampleSize?: number;
  medianDownGuardApplied?: boolean;
  smallDifferenceThreshold?: number;
  largeDifferenceThreshold?: number;
  lowerLargeThreshold?: number;
  lowerSmallThreshold?: number;
  upperSmallThreshold?: number;
  upperLargeThreshold?: number;
  baseEvaluation?: AreaCountEvaluation;
  suggestedEvaluation?: AreaCountEvaluation;
  suggestedJudge?: Exclude<AreaJudge, null>;
  areaRateAdjustment?: AreaRateAdjustment;
  decreaseRecommendation?: DecreaseRecommendation;
  summaryText: string;
  detailLines: string[];
};

const REQUIRED_SAMPLE_SIZE = 3;
const SHORT_REFERENCE_RECORDS = 16;
const LONG_REFERENCE_RECORDS = 52;
const MEDIAN_DOWN_GUARD_MAX_DROP = 2;
const DECREASE_RATE_THRESHOLD = 0.2;

// 新規15→17時の減少率は、通常9エリアと従来の季節商品で比較する参考情報。
const DECREASE_COMPARISON_AREA_IDS = new Set<AreaId>([
  "bento_men",
  "tempura",
  "yakitori",
  "chuka_fish",
  "onigiri",
  "sushi",
  "futomaki_chumaki",
  "inari",
  "hosomaki",
  "ryomi",
  "autumn",
]);

// 旧保存根拠を扱うpure helper専用。新しい比較対象で過去の意味を変えない。
const LEGACY_DECREASE_ADJUSTMENT_AREA_IDS = new Set<AreaId>([
  "bento_men", "tempura", "onigiri", "inari", "hosomaki",
  "ryomi",
  "autumn",
  "yakitori",
]);

/** Whether a new 15→17 reference may compare against a historical median. */
export function isAreaCountDecreaseComparisonEligible(params: {
  areaId: AreaId | null | undefined;
  discountTime: DiscountTime | null | undefined;
}): boolean {
  return Boolean(
    params.discountTime === "17" &&
    params.areaId && DECREASE_COMPARISON_AREA_IDS.has(params.areaId),
  );
}

/** Present the existing raw decrease decision; suppression never changes this label. */
export function getDecreaseRateAssessment(
  decrease: Pick<
    NonNullable<AreaCountDecisionBasis["decreaseAdjustment"]>,
    "canUse" | "direction"
  > | null | undefined,
): "良い" | "普通" | "悪い" | "判定なし" {
  if (!decrease?.canUse) return "判定なし";
  if (decrease.direction === "more_few") return "良い";
  if (decrease.direction === "more_many") return "悪い";
  return "普通";
}

/** This exception belongs to the business 15→17 comparison only. */
export function canSuppressAreaCountDecreaseAdjustment(params: {
  areaId: AreaId | null | undefined;
  discountTime: DiscountTime | null | undefined;
  basis: AreaCountDecisionBasis | null | undefined;
}): boolean {
  return Boolean(
    params.discountTime === "17" &&
    params.areaId && LEGACY_DECREASE_ADJUSTMENT_AREA_IDS.has(params.areaId) &&
    params.basis?.decreaseAdjustment?.mode !== "reference_only_v1" &&
    params.basis?.recommendationStatus === "ready" &&
    isAreaCountEvaluation(params.basis.baseEvaluation) &&
    params.basis.decreaseAdjustment?.canUse &&
    params.basis.decreaseAdjustment.previousDiscountTime === "15" &&
    params.basis.decreaseAdjustment.direction === "more_many",
  );
}

/**
 * Toggle only the automatic decrease layer. Reconstruct it from the raw base
 * each time, so restore/repeated cancel cannot accumulate one-step changes.
 * A saved explicit human final and its rate always take priority.
 */
export function setAreaCountDecreaseAdjustmentSuppressed(params: {
  areaId: AreaId | null | undefined;
  discountTime: DiscountTime | null | undefined;
  basis: AreaCountDecisionBasis;
  suppressed: boolean;
}): AreaCountDecisionBasis | null {
  if (!canSuppressAreaCountDecreaseAdjustment(params)) return null;
  const basis = params.basis;
  const decreaseAdjustment = { ...basis.decreaseAdjustment! };
  if (params.suppressed) {
    decreaseAdjustment.suppressed = true;
    decreaseAdjustment.suppressionReason = "additional_production";
  } else {
    delete decreaseAdjustment.suppressed;
    delete decreaseAdjustment.suppressionReason;
  }
  if (basis.evaluationSource === "manual") {
    return { ...basis, decreaseAdjustment };
  }
  const finalEvaluation = params.suppressed
    ? basis.baseEvaluation!
    : scoreToEvaluation(getEvaluationScore(basis.baseEvaluation!) + 1);
  return {
    ...basis,
    decreaseAdjustment,
    finalEvaluation,
    areaRateAdjustment: evaluationToRateAdjustment(finalEvaluation),
  };
}

export function getActualWeekdayLabel(weekday: number): ActualWeekdayLabel {
  switch (weekday) {
    case 0:
      return "日";
    case 1:
      return "月";
    case 2:
      return "火";
    case 3:
      return "水";
    case 4:
      return "木";
    case 5:
      return "金";
    case 6:
    default:
      return "土";
  }
}

function getActualComparisonWeekdayGroup(
  weekday: number,
  discountTime: AreaCountDiscountTime = "15",
): ActualWeekdayGroup {
  if (discountTime === "15" || discountTime === "17") {
    switch (weekday) {
      case 1:
      case 2:
        return discountTime === "15" ? "月火" : "日月火";
      case 3:
      case 4:
        return "水木";
      case 5:
      case 6:
        return discountTime === "15" ? "金土日" : "金土";
      case 0:
      default:
        return discountTime === "15" ? "金土日" : "日月火";
    }
  }
  return getActualWeekdayGroup(weekday, discountTime);
}

/** Legacy storage classification, including the existing SQL column values. */
export function getActualWeekdayGroup(
  weekday: number,
  discountTime: AreaCountDiscountTime = "15",
): ActualWeekdayGroup {
  switch (weekday) {
    case 1:
    case 3:
      return "月水";
    case 2:
    case 4:
      return discountTime === "15" ? "火木" : "火木日";
    case 5:
    case 6:
      return discountTime === "15" ? "金土日" : "金土";
    case 0:
    default:
      return discountTime === "15" ? "金土日" : "火木日";
  }
}

export function getAreaCountFallbackWeekdayGroup(params: {
  weekday: number;
  discountTime: AreaCountDiscountTime;
  date?: string | null;
  applyObonRule?: boolean;
}): ActualWeekdayGroup {
  const dateString = typeof params.date === "string" ? params.date : null;
  if (
    dateString !== null &&
    params.discountTime !== "15" &&
    isThreeDayHolidayMiddle(dateString)
  ) {
    return "三連休中日";
  }

  const nextDate = dateString === null
    ? null
    : addDaysToDateString(dateString, 1);
  const isObonBeforeNormalWeekday =
    dateString !== null &&
    params.applyObonRule !== false &&
    isObonDate(dateString) &&
    nextDate !== null &&
    !isObonDate(nextDate) &&
    isNormalWeekday(nextDate);
  if (
    dateString !== null &&
    (isHolidayBeforeNormalWeekday(dateString) || isObonBeforeNormalWeekday)
  ) {
    return "翌日平日祝日";
  }

  if (dateString !== null && isDayBeforeJapaneseHoliday(dateString)) {
    return params.discountTime === "15" ? "金土日" : "金土";
  }

  return getActualWeekdayGroup(params.weekday, params.discountTime);
}

/** Current fallback membership; captured storage classification stays separate. */
export function getAreaCountComparisonFallbackWeekdayGroup(
  params: Parameters<typeof getAreaCountFallbackWeekdayGroup>[0],
): ActualWeekdayGroup {
  const recordGroup = getAreaCountFallbackWeekdayGroup(params);
  if (recordGroup === "三連休中日" || recordGroup === "翌日平日祝日" ||
    (typeof params.date === "string" && isDayBeforeJapaneseHoliday(params.date))) {
    return recordGroup;
  }
  return getActualComparisonWeekdayGroup(params.weekday, params.discountTime);
}

export function getAreaCountComparisonWeekdayGroup(params: {
  weekday: number;
  discountTime: AreaCountDiscountTime;
  date?: string | null;
  applyObonRule?: boolean;
}): ActualWeekdayGroup {
  const recordGroup = getAreaCountComparisonFallbackWeekdayGroup(params);
  if (recordGroup === "三連休中日") return recordGroup;
  if (
    params.discountTime === "17" &&
    typeof params.date === "string" &&
    isLongHolidayMiddle(params.date)
  ) {
    return "金土";
  }
  if (recordGroup !== "翌日平日祝日") return recordGroup;
  return getActualComparisonWeekdayGroup(0, params.discountTime);
}

export function shouldForceAreaCountFallbackWeekdayGroup(params: {
  weekday: number;
  date?: string | null;
  applyObonRule?: boolean;
}): boolean {
  const dateString = typeof params.date === "string" ? params.date : null;
  if (dateString === null) return false;

  const isHoliday =
    isJapaneseHolidayOrObserved(dateString) ||
    (params.applyObonRule !== false && isObonDate(dateString));
  const isDayBeforeHoliday = isJapaneseHolidayOrObserved(addDaysToDateString(dateString, 1));

  // 祝日前日は通常曜日より翌日休みの影響を優先する。
  if (isDayBeforeHoliday) return true;

  if (!isHoliday) return false;

  // 金曜祝日は普通の金曜より連休初日寄りなので暫定グループ固定。
  if (params.weekday === 5) return true;

  // 土曜祝日は通常土曜と大きくズレにくいため、土曜単体データがあるなら優先する。
  if (params.weekday === 6) return false;

  // その他の祝日は通常曜日データより祝日用の暫定グループを優先する。
  return true;
}

export function getAreaCountSameItemLimit(_params: {
  weekdayBase?: WeekdayBaseLabel;
  weekday?: number;
  discountTime?: AreaCountDiscountTime;
}): number {
  void _params;
  // エリア残数入力の「同じ商品は〇個まで」は、曜日・時刻に関係なく常に10個に固定する。
  return 10;
}

function legacyWeekdayBaseToActualWeekdayGroup(
  weekdayBase: WeekdayBaseLabel | undefined,
  discountTime: AreaCountDiscountTime,
): ActualWeekdayGroup | null {
  switch (weekdayBase) {
    case "月水":
      return "月水";
    case "火木":
      return discountTime === "15" ? "火木" : "火木日";
    case "金土":
      return discountTime === "15" ? "金土日" : "金土";
    case "日":
      return discountTime === "15" ? "金土日" : "火木日";
    default:
      return null;
  }
}

export function isAreaCountAssistDiscountTime(
  discountTime: DiscountTime | undefined | null,
): discountTime is AreaCountDiscountTime {
  return (
    discountTime === "15" ||
    discountTime === "17" ||
    discountTime === "18" ||
    discountTime === "19" ||
    discountTime === "20"
  );
}

export function isAreaCountAssistTarget(params: {
  areaId: AreaId | null | undefined;
  discountTime: DiscountTime | undefined | null;
}): params is { areaId: AreaId; discountTime: AreaCountDiscountTime } {
  return Boolean(
    params.areaId && isAreaCountAssistDiscountTime(params.discountTime),
  );
}

function cloneAreaCountRecord(record: AreaCountRecord): AreaCountRecord {
  return {
    dataSchemaVersion: record.dataSchemaVersion,
    appVersion: record.appVersion,
    buildId: record.buildId,
    demandCycle: normalizeDemandCycle(record.demandCycle),
    date: record.date,
    sessionStartedAt: record.sessionStartedAt,
    recordedAt: record.recordedAt,
    areaId: record.areaId,
    discountTime: record.discountTime,
    weekdayBase: record.weekdayBase,
    actualWeekday: record.actualWeekday,
    actualWeekdayGroup: record.actualWeekdayGroup,
    calendarContext: record.calendarContext
      ? JSON.parse(JSON.stringify(record.calendarContext)) as AnalysisCalendarContext
      : undefined,
    analysisWeatherContext: record.analysisWeatherContext
      ? JSON.parse(JSON.stringify(record.analysisWeatherContext)) as AnalysisWeatherContext
      : undefined,
    count: record.count,
    userJudge: record.userJudge,
    humanEvaluationDetails: record.humanEvaluationDetails
      ? JSON.parse(JSON.stringify(record.humanEvaluationDetails)) as HumanEvaluationDetails
      : undefined,
    suggestedEvaluation: record.suggestedEvaluation,
    areaRateAdjustment: record.areaRateAdjustment,
    evaluationSource: record.evaluationSource,
    decisionBasis: record.decisionBasis
      ? JSON.parse(JSON.stringify(record.decisionBasis)) as AreaCountDecisionBasis
      : undefined,
    comfortPoint: record.comfortPoint,
  };
}

export function cloneAreaCountRecords(records: AreaCountRecord[]): AreaCountRecord[] {
  return records.map(cloneAreaCountRecord);
}

export function getAreaCountRecordIdentity(
  record: Pick<
    AreaCountRecord,
    "date" | "sessionStartedAt" | "areaId" | "discountTime" | "demandCycle"
  >,
): string {
  return JSON.stringify([
    record.date,
    record.sessionStartedAt,
    record.areaId,
    record.discountTime,
    normalizeDemandCycle(record.demandCycle),
  ]);
}

const AREA_COUNT_RECORD_DETAIL_FIELDS = [
  "dataSchemaVersion",
  "appVersion",
  "buildId",
  "weekdayBase",
  "actualWeekday",
  "calendarContext",
  "analysisWeatherContext",
  "userJudge",
  "humanEvaluationDetails",
  "suggestedEvaluation",
  "areaRateAdjustment",
  "evaluationSource",
  "decisionBasis",
  "comfortPoint",
] as const satisfies readonly (keyof AreaCountRecord)[];

function countDefinedDetailLeaves(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (Array.isArray(value)) {
    return 1 + value.reduce(
      (sum, item) => sum + countDefinedDetailLeaves(item),
      0,
    );
  }
  if (typeof value === "object") {
    return 1 + Object.values(value).reduce(
      (sum, item) => sum + countDefinedDetailLeaves(item),
      0,
    );
  }
  return 1;
}

export function getAreaCountRecordDetailRichness(
  record: AreaCountRecord,
): number {
  return AREA_COUNT_RECORD_DETAIL_FIELDS.reduce(
    (score, field) => score + countDefinedDetailLeaves(record[field]),
    0,
  );
}

function getDeterministicRecordFingerprint(record: AreaCountRecord): string {
  const fingerprintRecord = cloneAreaCountRecord(record);
  // Earlier releases normalized this label before canonical tie-breaking.
  // Preserve that ordering while returning the selected record's saved label.
  fingerprintRecord.actualWeekdayGroup = getRecordCalculationWeekdayGroup(record, false)
    ?? record.actualWeekdayGroup;
  return JSON.stringify(fingerprintRecord);
}

function selectDeterministicRichRecord(
  first: AreaCountRecord,
  second: AreaCountRecord,
): { primary: AreaCountRecord; secondary: AreaCountRecord } {
  const firstRichness = getAreaCountRecordDetailRichness(first);
  const secondRichness = getAreaCountRecordDetailRichness(second);
  if (firstRichness !== secondRichness) {
    return firstRichness > secondRichness
      ? { primary: first, secondary: second }
      : { primary: second, secondary: first };
  }

  return getDeterministicRecordFingerprint(first) >=
    getDeterministicRecordFingerprint(second)
    ? { primary: first, secondary: second }
    : { primary: second, secondary: first };
}

function supplementAreaCountRecordDetails(
  primary: AreaCountRecord,
  secondary: AreaCountRecord,
): AreaCountRecord {
  const merged = cloneAreaCountRecord(primary);

  for (const field of AREA_COUNT_RECORD_DETAIL_FIELDS) {
    if (merged[field] !== undefined || secondary[field] === undefined) continue;
    Object.assign(merged, {
      [field]: JSON.parse(JSON.stringify(secondary[field])) as unknown,
    });
  }

  return merged;
}

function compareAreaCountRecordTimestamps(
  first: AreaCountRecord,
  second: AreaCountRecord,
): number {
  const firstTimestamp = Date.parse(first.recordedAt);
  const secondTimestamp = Date.parse(second.recordedAt);
  if (Number.isFinite(firstTimestamp) && Number.isFinite(secondTimestamp)) {
    return firstTimestamp - secondTimestamp;
  }
  return first.recordedAt.localeCompare(second.recordedAt);
}

export function mergeAreaCountRecordPair(
  first: AreaCountRecord,
  second: AreaCountRecord,
): AreaCountRecord {
  if (
    getAreaCountRecordIdentity(first) !== getAreaCountRecordIdentity(second)
  ) {
    throw new Error("Cannot merge AreaCountRecord values with different identities");
  }

  const sameRevision =
    first.recordedAt === second.recordedAt && first.count === second.count;
  if (sameRevision) {
    const { primary, secondary } = selectDeterministicRichRecord(first, second);
    return supplementAreaCountRecordDetails(primary, secondary);
  }

  const recordedAtComparison = compareAreaCountRecordTimestamps(first, second);
  if (recordedAtComparison !== 0) {
    return recordedAtComparison > 0
      ? supplementAreaCountRecordDetails(first, second)
      : supplementAreaCountRecordDetails(second, first);
  }

  const { primary, secondary } = selectDeterministicRichRecord(first, second);
  return supplementAreaCountRecordDetails(primary, secondary);
}

export function mergeAreaCountRecordCollections(
  ...collections: readonly (readonly AreaCountRecord[])[]
): AreaCountRecord[] {
  const mergedByIdentity = new Map<string, AreaCountRecord>();

  for (const collection of collections) {
    for (const record of collection) {
      const identity = getAreaCountRecordIdentity(record);
      const current = mergedByIdentity.get(identity);
      mergedByIdentity.set(
        identity,
        current
          ? mergeAreaCountRecordPair(current, record)
          : cloneAreaCountRecord(record),
      );
    }
  }

  return [...mergedByIdentity.values()].sort((a, b) => {
    const recordedAtComparison = compareAreaCountRecordTimestamps(a, b);
    return recordedAtComparison !== 0
      ? recordedAtComparison
      : getAreaCountRecordIdentity(a).localeCompare(
          getAreaCountRecordIdentity(b),
        );
  });
}

function isAreaCountEvaluation(value: unknown): value is AreaCountEvaluation {
  return (
    value === "many" ||
    value === "slightly_many" ||
    value === "normal" ||
    value === "slightly_few" ||
    value === "few"
  );
}

function isAreaRateAdjustment(value: unknown): value is AreaRateAdjustment {
  return value === -10 || value === -5 || value === 0 || value === 5 || value === 10;
}

function isActualWeekdayGroup(value: unknown): value is ActualWeekdayGroup {
  return (
    value === "月火" ||
    value === "水木" ||
    value === "日月火" ||
    value === "月水" ||
    value === "火木" ||
    value === "金土日" ||
    value === "火木日" ||
    value === "金土" ||
    value === "三連休中日" ||
    value === "翌日平日祝日"
  );
}

function isActualWeekdayLabel(value: unknown): value is ActualWeekdayLabel {
  return value === "日" || value === "月" || value === "火" || value === "水" || value === "木" || value === "金" || value === "土";
}

function isAreaCountEvaluationSource(value: unknown): value is AreaCountEvaluationSource {
  return value === "manual" || value === "history";
}

function isRecommendationStatus(
  value: unknown,
): value is AreaCountRecommendation["status"] {
  return value === "disabled" || value === "insufficient" || value === "ready";
}

function isComparisonMode(value: unknown): value is AreaCountComparisonMode {
  return (
    value === "weekday" ||
    value === "fallback_group" ||
    value === "three_day_holiday_middle" ||
    value === "holiday_before_normal_weekday"
  );
}

function isDecreaseAdjustmentDirection(value: unknown): value is DecreaseAdjustmentDirection {
  return value === "more_many" || value === "more_few" || value === "none";
}

function normalizeFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function normalizeNonNegativeInteger(value: unknown): number | undefined {
  const numberValue = normalizeFiniteNumber(value);
  return numberValue === undefined || numberValue < 0 ? undefined : Math.round(numberValue);
}

function normalizeNonNegativeNumber(value: unknown): number | undefined {
  const numberValue = normalizeFiniteNumber(value);
  return numberValue === undefined || numberValue < 0 ? undefined : numberValue;
}

function normalizeThreeDayHolidaySundayReference(
  raw: unknown,
): NonNullable<AreaCountRecommendation["threeDayHolidayMiddleReference"]>["sundayReference"] {
  if (!raw || typeof raw !== "object") return undefined;
  const source = raw as NonNullable<
    NonNullable<AreaCountRecommendation["threeDayHolidayMiddleReference"]>["sundayReference"]
  >;
  const weekdaySampleSize = normalizeNonNegativeInteger(source.weekdaySampleSize);
  const sampleSize = normalizeNonNegativeInteger(source.sampleSize);
  const shortSampleSize = normalizeNonNegativeInteger(source.shortSampleSize);
  const longSampleSize = normalizeNonNegativeInteger(source.longSampleSize);
  if (
    (source.source !== "weekday" && source.source !== "fallback_group") ||
    typeof source.adopted !== "boolean" ||
    weekdaySampleSize === undefined || sampleSize === undefined ||
    shortSampleSize === undefined || longSampleSize === undefined
  ) return undefined;
  return {
    source: source.source,
    adopted: source.adopted,
    weekdaySampleSize,
    sampleSize,
    shortSampleSize,
    longSampleSize,
    medianCount: normalizeNonNegativeNumber(source.medianCount),
    shortMedianCount: normalizeNonNegativeNumber(source.shortMedianCount),
    longMedianCount: normalizeNonNegativeNumber(source.longMedianCount),
    medianDownGuardApplied: typeof source.medianDownGuardApplied === "boolean"
      ? source.medianDownGuardApplied
      : undefined,
    fallbackReason: source.fallbackReason === "insufficient_sunday_history"
      ? source.fallbackReason
      : undefined,
  };
}

function normalizeThreeDayHolidayMiddleReference(
  raw: unknown,
): AreaCountDecisionBasis["threeDayHolidayMiddleReference"] {
  if (!raw || typeof raw !== "object") return undefined;
  const source = raw as NonNullable<
    AreaCountDecisionBasis["threeDayHolidayMiddleReference"]
  >;
  const fireThursdaySundaySampleSize = normalizeNonNegativeInteger(
    source.fireThursdaySundaySampleSize,
  );
  const sundayMondayTuesdaySampleSize = normalizeNonNegativeInteger(
    source.sundayMondayTuesdaySampleSize,
  );
  const hasCurrentSundayFallback = source.sundayFallbackWeekdayGroup === "日月火" &&
    sundayMondayTuesdaySampleSize !== undefined;
  const fridaySaturdaySampleSize = normalizeNonNegativeInteger(
    source.fridaySaturdaySampleSize,
  );
  const fridayReference = normalizeOrdinaryWeekdayReference(source.fridayReference);
  if (
    (fireThursdaySundaySampleSize === undefined && !hasCurrentSundayFallback) ||
    (source.adoptedSource === "日月火" && !hasCurrentSundayFallback) ||
    (fridaySaturdaySampleSize === undefined && fridayReference?.weekday !== "金") ||
    (source.adoptedSource === "金" && fridayReference?.weekday !== "金") ||
    (source.adoptedSource !== "both" &&
      source.adoptedSource !== "日" &&
      source.adoptedSource !== "火木日" &&
      source.adoptedSource !== "日月火" &&
      source.adoptedSource !== "金" &&
      source.adoptedSource !== "金土" &&
      source.adoptedSource !== "none")
  ) {
    return undefined;
  }
  return {
    ...(fireThursdaySundaySampleSize !== undefined ? { fireThursdaySundaySampleSize } : {}),
    ...(fridaySaturdaySampleSize !== undefined ? { fridaySaturdaySampleSize } : {}),
    fireThursdaySundayMedianCount: normalizeNonNegativeNumber(
      source.fireThursdaySundayMedianCount,
    ),
    ...(hasCurrentSundayFallback ? {
      sundayFallbackWeekdayGroup: "日月火" as const,
      sundayMondayTuesdaySampleSize,
      sundayMondayTuesdayMedianCount: normalizeNonNegativeNumber(
        source.sundayMondayTuesdayMedianCount,
      ),
    } : {}),
    fridaySaturdayMedianCount: normalizeNonNegativeNumber(
      source.fridaySaturdayMedianCount,
    ),
    ...(fridayReference?.weekday === "金" ? { fridayReference } : {}),
    adoptedSource: source.adoptedSource,
    ...(source.sundayReference !== undefined
      ? { sundayReference: normalizeThreeDayHolidaySundayReference(source.sundayReference) }
      : {}),
  };
}

export function normalizeAreaCountDecisionBasis(
  raw: unknown,
  fallbackDemandCycle?: DemandCycle,
): AreaCountDecisionBasis | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const basis = raw as Partial<AreaCountDecisionBasis>;
  if (basis.ruleVersion !== AREA_COUNT_DECISION_RULE_VERSION) return undefined;
  if (!isRecommendationStatus(basis.recommendationStatus)) return undefined;

  const sampleSize = normalizeNonNegativeInteger(basis.sampleSize);
  const requiredSampleSize = normalizeNonNegativeInteger(basis.requiredSampleSize);
  if (sampleSize === undefined || requiredSampleSize === undefined) return undefined;
  const holidayReference = normalizeHolidayBeforeNormalWeekdayReference(
    basis.holidayBeforeNormalWeekdayReference,
  );
  const nextHolidayReference = normalizeOrdinaryWeekdayReference(
    basis.nextHolidayWeekdayReference,
  );

  let decreaseAdjustment: AreaCountDecisionBasis["decreaseAdjustment"];
  const rawDecrease = basis.decreaseAdjustment;
  if (rawDecrease && typeof rawDecrease === "object") {
    const decreaseSampleSize = normalizeNonNegativeInteger(rawDecrease.sampleSize);
    const decreaseRequiredSampleSize = normalizeNonNegativeInteger(rawDecrease.requiredSampleSize);
    if (
      typeof rawDecrease.canUse === "boolean" &&
      decreaseSampleSize !== undefined &&
      decreaseRequiredSampleSize !== undefined &&
      isDecreaseAdjustmentDirection(rawDecrease.direction)
    ) {
      decreaseAdjustment = {
        ...(rawDecrease.mode === "reference_only_v1"
          ? { mode: rawDecrease.mode }
          : {}),
        ...(rawDecrease.applied === false ? { applied: false as const } : {}),
        canUse: rawDecrease.canUse,
        sampleSize: decreaseSampleSize,
        requiredSampleSize: decreaseRequiredSampleSize,
        previousDiscountTime: isAreaCountAssistDiscountTime(rawDecrease.previousDiscountTime)
          ? rawDecrease.previousDiscountTime
          : undefined,
        previousCount: normalizeNonNegativeInteger(rawDecrease.previousCount),
        currentDecreaseRate: normalizeFiniteNumber(rawDecrease.currentDecreaseRate),
        medianDecreaseRate: normalizeFiniteNumber(rawDecrease.medianDecreaseRate),
        direction: rawDecrease.direction,
        ...(typeof rawDecrease.suppressed === "boolean"
          ? { suppressed: rawDecrease.suppressed }
          : {}),
        ...(rawDecrease.suppressionReason === "additional_production"
          ? { suppressionReason: rawDecrease.suppressionReason }
          : {}),
      };
    }
  }

  return {
    ruleVersion: AREA_COUNT_DECISION_RULE_VERSION,
    demandCycle: normalizeDemandCycle(basis.demandCycle ?? fallbackDemandCycle),
    evaluationSource: isAreaCountEvaluationSource(basis.evaluationSource)
      ? basis.evaluationSource
      : undefined,
    recommendationStatus: basis.recommendationStatus,
    actualWeekday: isActualWeekdayLabel(basis.actualWeekday) ? basis.actualWeekday : undefined,
    actualWeekdayGroup: isActualWeekdayGroup(basis.actualWeekdayGroup)
      ? basis.actualWeekdayGroup
      : undefined,
    ...(isActualWeekdayGroup(basis.comparisonWeekdayGroup)
      ? { comparisonWeekdayGroup: basis.comparisonWeekdayGroup }
      : {}),
    comparisonMode: isComparisonMode(basis.comparisonMode) ? basis.comparisonMode : undefined,
    ...(nextHolidayReference ? { nextHolidayWeekdayReference: nextHolidayReference } : {}),
    ...(holidayReference ? { holidayBeforeNormalWeekdayReference: holidayReference } : {}),
    threeDayHolidayMiddleReference: normalizeThreeDayHolidayMiddleReference(
      basis.threeDayHolidayMiddleReference,
    ),
    sampleSize,
    requiredSampleSize,
    medianCount: normalizeNonNegativeNumber(basis.medianCount),
    shortMedianCount: normalizeNonNegativeNumber(basis.shortMedianCount),
    longMedianCount: normalizeNonNegativeNumber(basis.longMedianCount),
    shortSampleSize: normalizeNonNegativeInteger(basis.shortSampleSize),
    longSampleSize: normalizeNonNegativeInteger(basis.longSampleSize),
    medianDownGuardApplied:
      typeof basis.medianDownGuardApplied === "boolean"
        ? basis.medianDownGuardApplied
        : undefined,
    smallDifferenceThreshold: normalizeNonNegativeNumber(basis.smallDifferenceThreshold),
    largeDifferenceThreshold: normalizeNonNegativeNumber(basis.largeDifferenceThreshold),
    lowerLargeThreshold: normalizeNonNegativeNumber(basis.lowerLargeThreshold),
    lowerSmallThreshold: normalizeNonNegativeNumber(basis.lowerSmallThreshold),
    upperSmallThreshold: normalizeNonNegativeNumber(basis.upperSmallThreshold),
    upperLargeThreshold: normalizeNonNegativeNumber(basis.upperLargeThreshold),
    baseEvaluation: isAreaCountEvaluation(basis.baseEvaluation)
      ? basis.baseEvaluation
      : undefined,
    finalEvaluation: isAreaCountEvaluation(basis.finalEvaluation)
      ? basis.finalEvaluation
      : undefined,
    areaRateAdjustment: isAreaRateAdjustment(basis.areaRateAdjustment)
      ? basis.areaRateAdjustment
      : undefined,
    decreaseAdjustment,
  };
}

export function buildAreaCountDecisionBasis(params: {
  recommendation: AreaCountRecommendation;
  evaluationSource?: AreaCountEvaluationSource;
  finalEvaluation?: AreaCountEvaluation;
  areaRateAdjustment?: AreaRateAdjustment;
}): AreaCountDecisionBasis {
  const decrease = params.recommendation.decreaseRecommendation;
  return {
    ruleVersion: AREA_COUNT_DECISION_RULE_VERSION,
    demandCycle: params.recommendation.demandCycle,
    evaluationSource: params.evaluationSource,
    recommendationStatus: params.recommendation.status,
    actualWeekday: params.recommendation.actualWeekday,
    actualWeekdayGroup: params.recommendation.actualWeekdayGroup,
    ...(params.recommendation.comparisonWeekdayGroup
      ? { comparisonWeekdayGroup: params.recommendation.comparisonWeekdayGroup }
      : {}),
    comparisonMode: params.recommendation.comparisonMode,
    ...(params.recommendation.nextHolidayWeekdayReference
      ? { nextHolidayWeekdayReference: { ...params.recommendation.nextHolidayWeekdayReference } }
      : {}),
    ...(params.recommendation.holidayBeforeNormalWeekdayReference
      ? { holidayBeforeNormalWeekdayReference: { ...params.recommendation.holidayBeforeNormalWeekdayReference } }
      : {}),
    threeDayHolidayMiddleReference:
      params.recommendation.threeDayHolidayMiddleReference
        ? JSON.parse(
            JSON.stringify(params.recommendation.threeDayHolidayMiddleReference),
          ) as NonNullable<
            AreaCountDecisionBasis["threeDayHolidayMiddleReference"]
          >
        : undefined,
    sampleSize: params.recommendation.sampleSize,
    requiredSampleSize: params.recommendation.requiredSampleSize,
    medianCount: params.recommendation.medianCount,
    shortMedianCount: params.recommendation.shortMedianCount,
    longMedianCount: params.recommendation.longMedianCount,
    shortSampleSize: params.recommendation.shortSampleSize,
    longSampleSize: params.recommendation.longSampleSize,
    medianDownGuardApplied: params.recommendation.medianDownGuardApplied,
    smallDifferenceThreshold: params.recommendation.smallDifferenceThreshold,
    largeDifferenceThreshold: params.recommendation.largeDifferenceThreshold,
    lowerLargeThreshold: params.recommendation.lowerLargeThreshold,
    lowerSmallThreshold: params.recommendation.lowerSmallThreshold,
    upperSmallThreshold: params.recommendation.upperSmallThreshold,
    upperLargeThreshold: params.recommendation.upperLargeThreshold,
    baseEvaluation: params.recommendation.baseEvaluation,
    finalEvaluation: params.finalEvaluation,
    areaRateAdjustment: params.areaRateAdjustment,
    decreaseAdjustment: decrease
      ? {
          ...(decrease.mode === "reference_only_v1" ? { mode: decrease.mode } : {}),
          ...(decrease.applied === false ? { applied: false as const } : {}),
          canUse: decrease.canUse,
          sampleSize: decrease.sampleSize,
          requiredSampleSize: decrease.requiredSampleSize,
          previousDiscountTime: decrease.previousDiscountTime,
          previousCount: decrease.previousCount,
          currentDecreaseRate: decrease.currentDecreaseRate,
          medianDecreaseRate: decrease.medianDecreaseRate,
          direction: decrease.direction,
        }
      : undefined,
  };
}

function inferWeekdayLabelFromDate(dateText: string): ActualWeekdayLabel | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return undefined;
  const date = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(date.getTime()) ||
    date.getFullYear() !== Number(dateText.slice(0, 4)) ||
    date.getMonth() + 1 !== Number(dateText.slice(5, 7)) ||
    date.getDate() !== Number(dateText.slice(8, 10))) return undefined;
  return getActualWeekdayLabel(date.getDay());
}

function actualWeekdayLabelToNumber(actualWeekday: ActualWeekdayLabel): number {
  switch (actualWeekday) {
    case "日":
      return 0;
    case "月":
      return 1;
    case "火":
      return 2;
    case "水":
      return 3;
    case "木":
      return 4;
    case "金":
      return 5;
    case "土":
      return 6;
  }
}

/** Derive current comparison membership without rewriting captured labels. */
function getRecordCalculationWeekdayGroup(
  record: Pick<AreaCountRecord, "actualWeekday" | "actualWeekdayGroup" | "date" | "discountTime" | "calendarContext" | "appVersion">,
  useCurrentGroups = true,
): ActualWeekdayGroup | null {
  const actualWeekday = record.actualWeekday ?? inferWeekdayLabelFromDate(record.date);
  if (!actualWeekday) {
    // A legacy group cannot identify an unknown weekday in the new 15/17 groups.
    return useCurrentGroups && (record.discountTime === "15" || record.discountTime === "17")
      ? null
      : record.actualWeekdayGroup;
  }
  const calendar = record.calendarContext;
  const applyObonRule = calendar
    ? calendar.isObon === true || calendar.calendarCondition === "obon"
    : supportsObonCalendarRule(record.appVersion);
  const resolveGroup = useCurrentGroups
    ? getAreaCountComparisonFallbackWeekdayGroup
    : getAreaCountFallbackWeekdayGroup;
  return resolveGroup({
    weekday: actualWeekdayLabelToNumber(actualWeekday),
    discountTime: record.discountTime,
    date: record.date,
    applyObonRule,
  });
}

export function normalizeAreaCountRecords(
  raw: unknown,
  fallbackDemandCycle?: DemandCycle,
): AreaCountRecord[] {
  if (!Array.isArray(raw)) return [];

  return raw.flatMap((item): AreaCountRecord[] => {
    if (!item || typeof item !== "object") return [];
    const record = item as Partial<AreaCountRecord>;

    if (typeof record.date !== "string") return [];
    if (typeof record.sessionStartedAt !== "string") return [];
    if (typeof record.recordedAt !== "string") return [];
    if (typeof record.areaId !== "string") return [];
    if (!isAreaCountAssistDiscountTime(record.discountTime)) return [];
    if (typeof record.count !== "number" || !Number.isFinite(record.count) || record.count < 0) return [];

    const legacyWeekdayBase =
      record.weekdayBase === "日" ||
      record.weekdayBase === "金土" ||
      record.weekdayBase === "火木" ||
      record.weekdayBase === "月水"
        ? record.weekdayBase
        : undefined;
    const actualWeekday = isActualWeekdayLabel(record.actualWeekday)
      ? record.actualWeekday
      : inferWeekdayLabelFromDate(record.date);
    const calendarContext = normalizeAnalysisCalendarContext(
      record.calendarContext,
    );
    // A captured calendar context is the immutable evidence of the rule that
    // was actually used. This matters when a pre-Obon session is resumed and
    // its new record is stamped with the currently running appVersion.
    const applyObonRule = calendarContext
      ? calendarContext.isObon === true ||
        calendarContext.calendarCondition === "obon"
      : supportsObonCalendarRule(record.appVersion);
    // Saved labels describe the rule used at capture time. Current comparison
    // membership is resolved separately and must not replace this evidence.
    const actualWeekdayGroup = isActualWeekdayGroup(record.actualWeekdayGroup)
      ? record.actualWeekdayGroup
      : actualWeekday
        ? getAreaCountFallbackWeekdayGroup({
          weekday: actualWeekdayLabelToNumber(actualWeekday),
          discountTime: record.discountTime,
          date: record.date,
          applyObonRule,
        })
        : legacyWeekdayBaseToActualWeekdayGroup(legacyWeekdayBase, record.discountTime);

    if (!actualWeekdayGroup) return [];

    const userJudge = isAreaCountEvaluation(record.userJudge)
      ? record.userJudge
      : undefined;

    const demandCycle = normalizeDemandCycle(
      record.demandCycle ?? fallbackDemandCycle,
    );
    const humanEvaluationDetails = normalizeHumanEvaluationDetails(
      record.humanEvaluationDetails,
    );
    const rawHumanEvaluationDemandCycle =
      record.humanEvaluationDetails &&
      typeof record.humanEvaluationDetails === "object"
        ? (record.humanEvaluationDetails as { demandCycle?: unknown }).demandCycle
        : undefined;
    const hasMatchingHumanEvaluationDemandCycle = Boolean(
      humanEvaluationDetails &&
      (humanEvaluationDetails.demandCycle === demandCycle ||
        (humanEvaluationDetails.humanEvaluationScale === 5 &&
          humanEvaluationDetails.demandCycle === undefined &&
          rawHumanEvaluationDemandCycle === undefined)),
    );

    return [
      {
        dataSchemaVersion:
          typeof record.dataSchemaVersion === "number" &&
          Number.isInteger(record.dataSchemaVersion) &&
          record.dataSchemaVersion >= 1
            ? record.dataSchemaVersion
            : undefined,
        appVersion:
          typeof record.appVersion === "string" && record.appVersion.trim()
            ? record.appVersion
            : undefined,
        buildId:
          typeof record.buildId === "string" && record.buildId.trim()
            ? record.buildId
            : undefined,
        demandCycle,
        date: record.date,
        sessionStartedAt: record.sessionStartedAt,
        recordedAt: record.recordedAt,
        areaId: record.areaId as AreaId,
        discountTime: record.discountTime,
        weekdayBase: legacyWeekdayBase,
        actualWeekday,
        actualWeekdayGroup,
        calendarContext,
        analysisWeatherContext: normalizeAnalysisWeatherContext(
          record.analysisWeatherContext,
        ),
        count: Math.round(record.count),
        userJudge,
        humanEvaluationDetails: hasMatchingHumanEvaluationDemandCycle
          ? humanEvaluationDetails
          : undefined,
        suggestedEvaluation: isAreaCountEvaluation(record.suggestedEvaluation)
          ? record.suggestedEvaluation
          : undefined,
        areaRateAdjustment: isAreaRateAdjustment(record.areaRateAdjustment)
          ? record.areaRateAdjustment
          : undefined,
        evaluationSource: isAreaCountEvaluationSource(record.evaluationSource)
          ? record.evaluationSource
          : undefined,
        decisionBasis: normalizeAreaCountDecisionBasis(
          record.decisionBasis,
          demandCycle,
        ),
        comfortPoint:
          typeof record.comfortPoint === "number" && Number.isFinite(record.comfortPoint)
            ? Math.max(-1, Math.min(3, Math.round(record.comfortPoint)))
            : undefined,
      },
    ];
  });
}

export function upsertAreaCountRecord(
  records: AreaCountRecord[],
  nextRecord: AreaCountRecord,
): AreaCountRecord[] {
  return mergeAreaCountRecordCollections(records, [nextRecord]);
}

function compareRecordFreshness(a: AreaCountRecord, b: AreaCountRecord): number {
  const recordedAtCompare = a.recordedAt.localeCompare(b.recordedAt);
  if (recordedAtCompare !== 0) return recordedAtCompare;
  return a.sessionStartedAt.localeCompare(b.sessionStartedAt);
}

export function dedupeLatestAreaCountRecordsByDateAreaTime(
  records: AreaCountRecord[],
): AreaCountRecord[] {
  const latestByKey = new Map<string, AreaCountRecord>();

  for (const record of records) {
    const key = `${record.date}__${record.areaId}__${record.discountTime}__${normalizeDemandCycle(record.demandCycle)}`;
    const current = latestByKey.get(key);

    if (!current || compareRecordFreshness(current, record) <= 0) {
      latestByKey.set(key, cloneAreaCountRecord(record));
    }
  }

  return [...latestByKey.values()].sort((a, b) => {
    const dateCompare = a.date.localeCompare(b.date);
    if (dateCompare !== 0) return dateCompare;
    return compareRecordFreshness(a, b);
  });
}

/**
 * Calculation-only population: normal/summer copies of one observation count
 * once. Persistence identity and its canonical merge remain cycle-aware.
 */
export function dedupeLatestAreaCountCalculationRecordsByDateAreaTime(
  records: readonly AreaCountRecord[],
): AreaCountRecord[] {
  const latestByKey = new Map<string, AreaCountRecord>();

  // Detail supplementation changes richness during a merge. Order raw copies
  // first so three or more conflicting copies cannot make the calculation's
  // chosen revision depend on source/input order; persistence stays unchanged.
  const orderedRecords = [...records].sort((first, second) => {
    const timestampComparison = compareAreaCountRecordTimestamps(first, second);
    if (timestampComparison !== 0) return -timestampComparison;
    const richnessComparison =
      getAreaCountRecordDetailRichness(second) - getAreaCountRecordDetailRichness(first);
    if (richnessComparison !== 0) return richnessComparison;
    const firstFingerprint = getDeterministicRecordFingerprint(first);
    const secondFingerprint = getDeterministicRecordFingerprint(second);
    return firstFingerprint === secondFingerprint
      ? 0
      : firstFingerprint > secondFingerprint ? -1 : 1;
  });

  // Preserve existing revision/detail merging for copies of the same saved
  // identity before choosing the formal observation across sessions/cycles.
  for (const record of mergeAreaCountRecordCollections(orderedRecords)) {
    const key = JSON.stringify([record.date, record.areaId, record.discountTime]);
    const current = latestByKey.get(key);
    if (!current) {
      latestByKey.set(key, cloneAreaCountRecord(record));
      continue;
    }

    const recordedAtComparison = compareAreaCountRecordTimestamps(current, record);
    const sessionComparison = current.sessionStartedAt.localeCompare(record.sessionStartedAt);
    const freshnessComparison = recordedAtComparison || sessionComparison;
    const selected = freshnessComparison === 0
      ? selectDeterministicRichRecord(current, record).primary
      : freshnessComparison > 0
        ? current
        : record;
    // Do not supplement details across different saved identities: the chosen
    // observation keeps its own demandCycle/calendar/decision metadata.
    latestByKey.set(key, cloneAreaCountRecord(selected));
  }

  return [...latestByKey.values()].sort((a, b) => {
    const dateComparison = a.date.localeCompare(b.date);
    if (dateComparison !== 0) return dateComparison;
    const freshnessComparison = compareRecordFreshness(a, b);
    return freshnessComparison !== 0
      ? freshnessComparison
      : getAreaCountRecordIdentity(a).localeCompare(getAreaCountRecordIdentity(b));
  });
}

declare const areaCountCalculationPopulationBrand: unique symbol;

/** Explicit immutable history snapshot; create again when history changes. */
export type AreaCountCalculationPopulation = {
  readonly recordCount: number;
  readonly [areaCountCalculationPopulationBrand]: true;
};

type PreparedAreaCountData = {
  recordsByAreaTime: Map<AreaId, Map<AreaCountDiscountTime, AreaCountRecord[]>>;
  recordsByObservation: Map<string, AreaCountRecord>;
};

// Only explicit prepared handles are keys. Raw mutable input arrays are never
// cached, and unused history generations can be garbage collected.
const preparedAreaCountPopulations = new WeakMap<
  AreaCountCalculationPopulation,
  PreparedAreaCountData
>();

function freezeCalculationValue(value: unknown): void {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freezeCalculationValue(child);
  Object.freeze(value);
}

function getCalculationObservationKey(params: {
  date: string;
  areaId: AreaId;
  discountTime: AreaCountDiscountTime;
}): string {
  return JSON.stringify([params.date, params.areaId, params.discountTime]);
}

/**
 * Normalize and canonicalize once per explicit history generation. The same
 * 9-36 canonical policy is used; persistence records and metadata are untouched.
 * Index sorting is stable, preserving the canonical order for timestamp ties.
 */
export function prepareAreaCountCalculationPopulation(
  records: readonly AreaCountRecord[],
): AreaCountCalculationPopulation {
  const calculationRecords = dedupeLatestAreaCountCalculationRecordsByDateAreaTime(
    normalizeAreaCountRecords(records),
  );
  const recordsByAreaTime = new Map<AreaId, Map<AreaCountDiscountTime, AreaCountRecord[]>>();
  const recordsByObservation = new Map<string, AreaCountRecord>();
  for (const record of calculationRecords) {
    freezeCalculationValue(record);
    let timeRecords = recordsByAreaTime.get(record.areaId);
    if (!timeRecords) {
      timeRecords = new Map();
      recordsByAreaTime.set(record.areaId, timeRecords);
    }
    let matchingRecords = timeRecords.get(record.discountTime);
    if (!matchingRecords) {
      matchingRecords = [];
      timeRecords.set(record.discountTime, matchingRecords);
    }
    matchingRecords.push(record);
    recordsByObservation.set(getCalculationObservationKey(record), record);
  }
  for (const timeRecords of recordsByAreaTime.values()) {
    for (const matchingRecords of timeRecords.values()) {
      matchingRecords.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
      Object.freeze(matchingRecords);
    }
  }
  const population = Object.freeze({
    recordCount: calculationRecords.length,
  }) as AreaCountCalculationPopulation;
  preparedAreaCountPopulations.set(population, {
    recordsByAreaTime,
    recordsByObservation,
  });
  return population;
}

function getHistoricalAreaCountRecords(
  records: AreaCountRecord[],
  currentDate: string,
): AreaCountRecord[] {
  return records.filter((record) => record.date < currentDate);
}

function getMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const center = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[center];
  return Math.round((sorted[center - 1] + sorted[center]) / 2);
}

function getMedianFloat(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const center = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[center];
  return (sorted[center - 1] + sorted[center]) / 2;
}

export function evaluationText(evaluation: AreaCountEvaluation): string {
  switch (evaluation) {
    case "many":
      return "多い";
    case "slightly_many":
      return "やや多い";
    case "normal":
      return "普通";
    case "slightly_few":
      return "やや少ない";
    case "few":
      return "少ない";
  }
}

function evaluationToLegacyJudge(evaluation: AreaCountEvaluation): Exclude<AreaJudge, null> {
  switch (evaluation) {
    case "many":
    case "slightly_many":
      return "many";
    case "slightly_few":
    case "few":
      return "few";
    case "normal":
      return "normal";
  }
}

export function evaluationToRateAdjustment(evaluation: AreaCountEvaluation): AreaRateAdjustment {
  switch (evaluation) {
    case "many":
      return 10;
    case "slightly_many":
      return 5;
    case "normal":
      return 0;
    case "slightly_few":
      return -5;
    case "few":
      return -10;
  }
}

function formatRateAdjustment(value: AreaRateAdjustment): string {
  if (value > 0) return `+${value}%`;
  if (value < 0) return `${value}%`;
  return "±0%";
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getEvaluationFromCount(params: {
  count: number;
  referenceCount: number;
}): {
  evaluation: AreaCountEvaluation;
  smallDifferenceThreshold: number;
  largeDifferenceThreshold: number;
  lowerLargeThreshold: number;
  lowerSmallThreshold: number;
  upperSmallThreshold: number;
  upperLargeThreshold: number;
} {
  const smallDifferenceThreshold = Math.max(2, Math.ceil(params.referenceCount * 0.1));
  const largeDifferenceThreshold = Math.max(4, Math.ceil(params.referenceCount * 0.2));
  const lowerLargeThreshold = Math.max(0, params.referenceCount - largeDifferenceThreshold);
  const lowerSmallThreshold = Math.max(0, params.referenceCount - smallDifferenceThreshold);
  const upperSmallThreshold = params.referenceCount + smallDifferenceThreshold;
  const upperLargeThreshold = params.referenceCount + largeDifferenceThreshold;

  let evaluation: AreaCountEvaluation = "normal";
  if (params.count >= upperLargeThreshold) {
    evaluation = "many";
  } else if (params.count >= upperSmallThreshold) {
    evaluation = "slightly_many";
  } else if (params.count <= lowerLargeThreshold) {
    evaluation = "few";
  } else if (params.count <= lowerSmallThreshold) {
    evaluation = "slightly_few";
  }

  return {
    evaluation,
    smallDifferenceThreshold,
    largeDifferenceThreshold,
    lowerLargeThreshold,
    lowerSmallThreshold,
    upperSmallThreshold,
    upperLargeThreshold,
  };
}

function getEvaluationScore(evaluation: AreaCountEvaluation): number {
  switch (evaluation) {
    case "few":
      return -2;
    case "slightly_few":
      return -1;
    case "normal":
      return 0;
    case "slightly_many":
      return 1;
    case "many":
      return 2;
  }
}

function scoreToEvaluation(score: number): AreaCountEvaluation {
  switch (clamp(score, -2, 2)) {
    case -2:
      return "few";
    case -1:
      return "slightly_few";
    case 1:
      return "slightly_many";
    case 2:
      return "many";
    case 0:
    default:
      return "normal";
  }
}

function getPreviousDiscountTimeForDecrease(params: {
  areaId: AreaId;
  discountTime: DiscountTime;
}): AreaCountDiscountTime | null {
  if (params.discountTime === "17") {
    return "15";
  }

  // 18時30分はバラ商品をパック化して値引対象へ加えるため、17時との単純な減少率比較はしない。
  if (params.discountTime === "18") return null;
  if (params.discountTime === "19") return "18";
  return null;
}

function getLatestRecord(records: ReadonlyMap<string, AreaCountRecord>, params: {
  date: string;
  areaId: AreaId;
  discountTime: AreaCountDiscountTime;
}): AreaCountRecord | null {
  // The calculation population already contains one formal observation per
  // business date/area/time, including when persisted cycles differ.
  return records.get(getCalculationObservationKey(params)) ?? null;
}

/** Read the same formal observation used by calculations, without exposing its cache. */
export function getAreaCountFormalObservation(params: {
  records: readonly AreaCountRecord[];
  preparedPopulation?: AreaCountCalculationPopulation;
  date: string | null | undefined;
  areaId: AreaId | null | undefined;
  discountTime: DiscountTime | null | undefined;
}): AreaCountRecord | null {
  if (
    !params.date || !params.areaId ||
    !isAreaCountAssistDiscountTime(params.discountTime)
  ) return null;

  const preparedData = (params.preparedPopulation
    ? preparedAreaCountPopulations.get(params.preparedPopulation)
    : undefined) ?? preparedAreaCountPopulations.get(
    prepareAreaCountCalculationPopulation(params.records),
  )!;
  const record = getLatestRecord(preparedData.recordsByObservation, {
    date: params.date,
    areaId: params.areaId,
    discountTime: params.discountTime,
  });
  return record ? cloneAreaCountRecord(record) : null;
}

type ReferenceRecords = {
  matchedRecords: AreaCountRecord[];
  longMatchedRecords: AreaCountRecord[];
  comparisonMode: AreaCountComparisonMode;
  weekdaySampleSize: number;
  fallbackSampleSize: number;
  forceFallbackWeekdayGroup: boolean;
  hasValidReference: boolean;
  nextHolidayWeekdayReference?: OrdinaryWeekdayReference;
  holidayBeforeNormalWeekdayReference?: HolidayBeforeNormalWeekdayReference;
  threeDayHolidayMiddleReference?: NonNullable<
    AreaCountRecommendation["threeDayHolidayMiddleReference"]
  >;
};

function getReferenceRecords(params: {
  shortRecords: AreaCountRecord[];
  longRecords: AreaCountRecord[];
  areaId: AreaId;
  discountTime: AreaCountDiscountTime;
  actualWeekday: ActualWeekdayLabel;
  fallbackWeekdayGroup: ActualWeekdayGroup;
  forceFallbackWeekdayGroup: boolean;
}): ReferenceRecords {
  const sameWeekdayAllRecords = params.shortRecords
    .filter((record) => {
      return (
        record.areaId === params.areaId &&
        record.discountTime === params.discountTime &&
        record.actualWeekday === params.actualWeekday
      );
    });
  const sameWeekdayLongRecords = params.longRecords === params.shortRecords
    ? sameWeekdayAllRecords
    : params.longRecords
    .filter((record) => {
      return (
        record.areaId === params.areaId &&
        record.discountTime === params.discountTime &&
        record.actualWeekday === params.actualWeekday
      );
    });

  if (!params.forceFallbackWeekdayGroup && sameWeekdayAllRecords.length >= REQUIRED_SAMPLE_SIZE) {
    return {
      matchedRecords: sameWeekdayAllRecords.slice(-SHORT_REFERENCE_RECORDS),
      longMatchedRecords: sameWeekdayLongRecords.slice(-LONG_REFERENCE_RECORDS),
      comparisonMode: "weekday",
      weekdaySampleSize: sameWeekdayAllRecords.length,
      fallbackSampleSize: 0,
      forceFallbackWeekdayGroup: false,
      hasValidReference: true,
    };
  }

  const fallbackAllRecords = params.shortRecords
    .filter((record) => {
      return (
        record.areaId === params.areaId &&
        record.discountTime === params.discountTime &&
        getRecordCalculationWeekdayGroup(record) === params.fallbackWeekdayGroup
      );
    });
  const fallbackLongRecords = params.longRecords === params.shortRecords
    ? fallbackAllRecords
    : params.longRecords
    .filter((record) => {
      return (
        record.areaId === params.areaId &&
        record.discountTime === params.discountTime &&
        getRecordCalculationWeekdayGroup(record) === params.fallbackWeekdayGroup
      );
    });

  return {
    matchedRecords: fallbackAllRecords.slice(-SHORT_REFERENCE_RECORDS),
    longMatchedRecords: fallbackLongRecords.slice(-LONG_REFERENCE_RECORDS),
    comparisonMode: "fallback_group",
    weekdaySampleSize: sameWeekdayAllRecords.length,
    fallbackSampleSize: fallbackAllRecords.length,
    forceFallbackWeekdayGroup: params.forceFallbackWeekdayGroup,
    hasValidReference: fallbackAllRecords.length >= REQUIRED_SAMPLE_SIZE,
  };
}

type ReferenceMedian = {
  shortMedianCount: number;
  longMedianCount?: number;
  adoptedMedianCount: number;
  medianDownGuardApplied: boolean;
};

function getGuardedReferenceMedian(params: {
  shortRecords: AreaCountRecord[];
  longRecords: AreaCountRecord[];
  comparisonMode: Exclude<AreaCountComparisonMode, "three_day_holiday_middle">;
}): ReferenceMedian {
  const shortMedianCount = getMedian(params.shortRecords.map((record) => record.count));
  const longMedianCount = params.longRecords.length > 0
    ? getMedian(params.longRecords.map((record) => record.count))
    : undefined;

  // 暫定グループはデータが少ない時の代替なので、まずは従来どおり直近中央値で判定する。
  if (params.comparisonMode !== "weekday") {
    return {
      shortMedianCount,
      longMedianCount,
      adoptedMedianCount: shortMedianCount,
      medianDownGuardApplied: false,
    };
  }

  if (longMedianCount === undefined || shortMedianCount >= longMedianCount) {
    return {
      shortMedianCount,
      longMedianCount,
      adoptedMedianCount: shortMedianCount,
      medianDownGuardApplied: false,
    };
  }

  const guardedMedianCount = Math.max(
    shortMedianCount,
    longMedianCount - MEDIAN_DOWN_GUARD_MAX_DROP
  );

  return {
    shortMedianCount,
    longMedianCount,
    adoptedMedianCount: guardedMedianCount,
    medianDownGuardApplied: guardedMedianCount !== shortMedianCount,
  };
}

function isOrdinaryWeekdayReferenceRecord(
  record: AreaCountRecord,
  weekday: OrdinaryWeekdayReference["weekday"],
  excludeObon: boolean,
): boolean {
  const calendar = record.calendarContext;
  // Follow the same captured/version-aware Obon boundary as normalization.
  // This selects candidates only and never reclassifies the saved record.
  const applyObonRule = calendar
    ? calendar.isObon === true || calendar.calendarCondition === "obon"
    : supportsObonCalendarRule(record.appVersion);
  return record.actualWeekday === weekday &&
    inferWeekdayLabelFromDate(record.date) === weekday &&
    getRecordCalculationWeekdayGroup(record) === getActualComparisonWeekdayGroup(
      actualWeekdayLabelToNumber(weekday), record.discountTime,
    ) &&
    !isJapaneseHolidayOrObserved(record.date) &&
    !isDayBeforeJapaneseHoliday(record.date) &&
    !isThreeDayHolidayMiddle(record.date) &&
    !isLongHolidayMiddle(record.date) &&
    !((excludeObon || applyObonRule) && isObonDate(record.date)) &&
    (!calendar || (
      calendar.calendarCondition === "ordinary" &&
      !calendar.isHoliday && !calendar.isDayBeforeHoliday &&
      calendar.isObon !== true
    ));
}

function getOrdinaryWeekdayReference(params: {
  shortRecords: AreaCountRecord[];
  longRecords: AreaCountRecord[];
  areaId: AreaId;
  discountTime: AreaCountDiscountTime;
}, weekday: OrdinaryWeekdayReference["weekday"], excludeObon = false): ReferenceRecords {
  const matches = (record: AreaCountRecord) =>
    isOrdinaryWeekdayReferenceRecord(record, weekday, excludeObon);
  const ordinaryRecords = params.shortRecords.filter(matches);
  const ordinaryLongRecords = params.longRecords === params.shortRecords
    ? ordinaryRecords
    : params.longRecords.filter(matches);
  return getReferenceRecords({
    shortRecords: ordinaryRecords,
    longRecords: ordinaryLongRecords,
    areaId: params.areaId,
    discountTime: params.discountTime,
    actualWeekday: weekday,
    fallbackWeekdayGroup: getActualComparisonWeekdayGroup(
      actualWeekdayLabelToNumber(weekday), params.discountTime,
    ),
    forceFallbackWeekdayGroup: false,
  });
}

function captureOrdinaryWeekdayReference(
  weekday: OrdinaryWeekdayReference["weekday"],
  reference: ReferenceRecords,
  median?: ReferenceMedian,
): OrdinaryWeekdayReference {
  return {
    weekday,
    adopted: Boolean(median),
    sampleSize: reference.weekdaySampleSize,
    requiredSampleSize: REQUIRED_SAMPLE_SIZE,
    shortSampleSize: reference.matchedRecords.length,
    longSampleSize: reference.longMatchedRecords.length,
    ...(median ? {
      medianCount: median.adoptedMedianCount,
      shortMedianCount: median.shortMedianCount,
      longMedianCount: median.longMedianCount,
      medianDownGuardApplied: median.medianDownGuardApplied,
    } : {}),
  };
}

function getNextHolidayReference(
  params: Parameters<typeof getOrdinaryWeekdayReference>[0],
  weekday: OrdinaryWeekdayReference["weekday"],
): { reference: ReferenceRecords; referenceMedian?: ReferenceMedian } {
  const reference = getOrdinaryWeekdayReference(params, weekday, true);
  const referenceMedian = reference.hasValidReference
    ? getGuardedReferenceMedian({
        shortRecords: reference.matchedRecords,
        longRecords: reference.longMatchedRecords,
        comparisonMode: "weekday",
      })
    : undefined;
  return {
    reference: {
      ...reference,
      comparisonMode: "weekday",
      nextHolidayWeekdayReference: captureOrdinaryWeekdayReference(
        weekday, reference, referenceMedian,
      ),
    },
    referenceMedian,
  };
}

/** 保存した単曜日の採用根拠だけを表示する。 */
export function getNextHolidayWeekdayReferenceDetailLines(
  reference: OrdinaryWeekdayReference,
  role?: "friday_side",
): string[] {
  const label = reference.weekday === "金" ? "金曜" : "日曜";
  const lines = [
    `通常の${label}の記録：${reference.sampleSize}/${reference.requiredSampleSize}件`,
  ];
  if (!reference.adopted) {
    lines.push(`基準不足：通常の${label}は${reference.requiredSampleSize}件必要です。`);
    return lines;
  }
  const formatMedian = (value: number | undefined) =>
    value === undefined ? "数値未保存" : `${value}個`;
  lines.push(
    `${label}の短期中央値：${formatMedian(reference.shortMedianCount)}（直近${reference.shortSampleSize}件）`,
    `${label}の長期中央値：${formatMedian(reference.longMedianCount)}（最大${reference.longSampleSize}件）`,
    `${role === "friday_side" ? "金曜側は" : ""}通常の${label}単体を採用：${formatMedian(reference.medianCount)}${reference.medianDownGuardApplied ? "（下振れガード適用）" : ""}。`,
  );
  return lines;
}

function getHolidayBeforeNormalWeekdayReference(params: {
  shortRecords: AreaCountRecord[];
  longRecords: AreaCountRecord[];
  areaId: AreaId;
  discountTime: "15" | "17";
  fallbackReference: ReferenceRecords;
}): { reference: ReferenceRecords; referenceMedian?: ReferenceMedian } {
  const sundayReference = getOrdinaryWeekdayReference(params, "日");
  const useSundayWeekday = sundayReference.comparisonMode === "weekday";
  const selectedReference = useSundayWeekday ? sundayReference : params.fallbackReference;
  const referenceMedian = selectedReference.hasValidReference
    ? getGuardedReferenceMedian({
        shortRecords: selectedReference.matchedRecords,
        longRecords: selectedReference.longMatchedRecords,
        comparisonMode: useSundayWeekday ? "weekday" : "fallback_group",
      })
    : undefined;
  return {
    reference: {
      ...selectedReference,
      comparisonMode: "holiday_before_normal_weekday",
      holidayBeforeNormalWeekdayReference: {
        source: useSundayWeekday ? "weekday" : "fallback_group",
        adopted: selectedReference.hasValidReference,
        weekdaySampleSize: sundayReference.weekdaySampleSize,
        requiredSampleSize: REQUIRED_SAMPLE_SIZE,
        fallbackWeekdayGroup: params.discountTime === "15" ? "金土日" : "日月火",
        fallbackSampleSize: params.fallbackReference.fallbackSampleSize,
        sampleSize: useSundayWeekday
          ? sundayReference.weekdaySampleSize
          : params.fallbackReference.fallbackSampleSize,
        shortSampleSize: selectedReference.matchedRecords.length,
        longSampleSize: selectedReference.longMatchedRecords.length,
        ...(referenceMedian ? {
          medianCount: referenceMedian.adoptedMedianCount,
          shortMedianCount: referenceMedian.shortMedianCount,
          longMedianCount: referenceMedian.longMedianCount,
          medianDownGuardApplied: referenceMedian.medianDownGuardApplied,
        } : {}),
        ...(useSundayWeekday ? {} : { fallbackReason: "insufficient_sunday_history" as const }),
      },
    },
    referenceMedian,
  };
}

/** Format captured evidence only; opening details never recalculates history. */
export function getHolidayBeforeNormalWeekdayReferenceDetailLines(
  reference: HolidayBeforeNormalWeekdayReference,
): string[] {
  const group = reference.fallbackWeekdayGroup;
  const usesSundayWeekday = reference.source === "weekday";
  const formatMedian = (value: number | undefined) => value === undefined
    ? "数値未保存"
    : `${value}個`;
  const lines = [
    `通常の日曜の記録：${reference.weekdaySampleSize}/${reference.requiredSampleSize}件`,
  ];
  if (!usesSundayWeekday) {
    lines.push(
      `通常の日曜の記録が足りないため、${group}へフォールバックします。`,
      `${group}の記録：${reference.fallbackSampleSize}/${reference.requiredSampleSize}件`,
    );
  }
  if (!reference.adopted) {
    lines.push("日曜単体と代替グループの両方で基準が不足しているため、履歴不足扱いにします。");
    return lines;
  }
  const label = usesSundayWeekday ? "日曜" : group;
  lines.push(
    `${label}の短期中央値：${formatMedian(reference.shortMedianCount)}（直近${reference.shortSampleSize}件）`,
    `${label}の長期中央値：${formatMedian(reference.longMedianCount)}（最大${reference.longSampleSize}件）`,
  );
  if (usesSundayWeekday && reference.medianDownGuardApplied) {
    lines.push(reference.medianCount === undefined
      ? "日曜の基準を下げすぎないようにした記録があります（採用基準の数値未保存）。"
      : `日曜の短期が長期より少ないため、基準を下げすぎないように${reference.medianCount}個を採用。`);
  }
  if (!usesSundayWeekday) lines.push("代替グループは短期中央値で判定します。");
  lines.push(`${usesSundayWeekday ? "通常の日曜単体" : `代替グループ（${group}）`}を採用：${formatMedian(reference.medianCount)}。`);
  return lines;
}

function getThreeDayHolidayMiddleReference(params: {
  shortRecords: AreaCountRecord[];
  longRecords: AreaCountRecord[];
  areaId: AreaId;
  discountTime: AreaCountDiscountTime;
  actualWeekday: ActualWeekdayLabel;
  useOrdinaryFriday: boolean;
}): { reference: ReferenceRecords; referenceMedian?: ReferenceMedian } {
  const getGroupReference = (fallbackWeekdayGroup: ActualWeekdayGroup) =>
    getReferenceRecords({
      shortRecords: params.shortRecords,
      longRecords: params.longRecords,
      areaId: params.areaId,
      discountTime: params.discountTime,
      actualWeekday: params.actualWeekday,
      fallbackWeekdayGroup,
      forceFallbackWeekdayGroup: true,
    });

  const sundayFallbackWeekdayGroup = params.discountTime === "17" ? "日月火" : "火木日";
  const sundayFallbackReference = getGroupReference(sundayFallbackWeekdayGroup);
  const fridaySideReference = params.useOrdinaryFriday
    ? getOrdinaryWeekdayReference(params, "金", true)
    : getGroupReference("金土");
  const fridaySideSampleSize = params.useOrdinaryFriday
    ? fridaySideReference.weekdaySampleSize
    : fridaySideReference.fallbackSampleSize;
  const sundayWeekdayReference = getOrdinaryWeekdayReference(params, "日", params.useOrdinaryFriday);
  const useSundayWeekday = sundayWeekdayReference.comparisonMode === "weekday";
  const sundaySideReference = useSundayWeekday
    ? sundayWeekdayReference
    : sundayFallbackReference;
  const sundaySideMedian = sundaySideReference.hasValidReference
    ? getGuardedReferenceMedian({
        shortRecords: sundaySideReference.matchedRecords,
        longRecords: sundaySideReference.longMatchedRecords,
        comparisonMode: useSundayWeekday ? "weekday" : "fallback_group",
      })
    : undefined;
  const fridaySideMedian = fridaySideReference.hasValidReference
    ? getGuardedReferenceMedian({
        shortRecords: fridaySideReference.matchedRecords,
        longRecords: fridaySideReference.longMatchedRecords,
        comparisonMode: params.useOrdinaryFriday ? "weekday" : "fallback_group",
      })
    : undefined;

  const adoptedSource =
    sundaySideMedian && fridaySideMedian
      ? "both"
      : sundaySideMedian
        ? useSundayWeekday ? "日" : sundayFallbackWeekdayGroup
        : fridaySideMedian
          ? params.useOrdinaryFriday ? "金" : "金土"
          : "none";
  const validReferences = [
    sundaySideMedian
      ? { reference: sundaySideReference, median: sundaySideMedian }
      : null,
    fridaySideMedian
      ? { reference: fridaySideReference, median: fridaySideMedian }
      : null,
  ].filter((item): item is { reference: ReferenceRecords; median: ReferenceMedian } => item !== null);

  const insufficientReference =
    sundaySideReference.fallbackSampleSize >= fridaySideSampleSize
      ? sundaySideReference
      : fridaySideReference;
  const matchedRecords = validReferences.length > 0
    ? validReferences
        .flatMap((item) => item.reference.matchedRecords)
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    : insufficientReference.matchedRecords;
  const longMatchedRecords = validReferences.length > 0
    ? validReferences
        .flatMap((item) => item.reference.longMatchedRecords)
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    : insufficientReference.longMatchedRecords;

  const combineValidMedians = (
    selector: (median: ReferenceMedian) => number | undefined,
  ): number | undefined => {
    const values = validReferences.flatMap((item) => {
      const value = selector(item.median);
      return value === undefined ? [] : [value];
    });
    if (values.length === 0) return undefined;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  };

  const referenceMedian: ReferenceMedian | undefined = validReferences.length > 0
    ? {
        shortMedianCount: combineValidMedians((median) => median.shortMedianCount) as number,
        longMedianCount: combineValidMedians((median) => median.longMedianCount),
        adoptedMedianCount: combineValidMedians((median) => median.adoptedMedianCount) as number,
        medianDownGuardApplied: validReferences.some(
          (item) => item.median.medianDownGuardApplied,
        ),
      }
    : undefined;

  return {
    reference: {
      matchedRecords,
      longMatchedRecords,
      comparisonMode: "three_day_holiday_middle",
      weekdaySampleSize: 0,
      fallbackSampleSize: Math.max(
        useSundayWeekday
          ? sundayWeekdayReference.weekdaySampleSize
          : sundayFallbackReference.fallbackSampleSize,
        fridaySideSampleSize,
      ),
      forceFallbackWeekdayGroup: true,
      hasValidReference: validReferences.length > 0,
      threeDayHolidayMiddleReference: {
        ...(sundayFallbackWeekdayGroup === "日月火" ? {
          sundayFallbackWeekdayGroup,
          sundayMondayTuesdaySampleSize: sundayFallbackReference.fallbackSampleSize,
          sundayMondayTuesdayMedianCount: useSundayWeekday
            ? undefined
            : sundaySideMedian?.adoptedMedianCount,
        } : {
          fireThursdaySundaySampleSize: sundayFallbackReference.fallbackSampleSize,
          fireThursdaySundayMedianCount: useSundayWeekday
            ? undefined
            : sundaySideMedian?.adoptedMedianCount,
        }),
        ...(params.useOrdinaryFriday ? {
          fridayReference: captureOrdinaryWeekdayReference(
            "金", fridaySideReference, fridaySideMedian,
          ),
        } : {
          fridaySaturdaySampleSize: fridaySideSampleSize,
          fridaySaturdayMedianCount: fridaySideMedian?.adoptedMedianCount,
        }),
        adoptedSource,
        sundayReference: {
          source: useSundayWeekday ? "weekday" : "fallback_group",
          adopted: sundaySideMedian !== undefined,
          weekdaySampleSize: sundayWeekdayReference.weekdaySampleSize,
          sampleSize: useSundayWeekday
            ? sundayWeekdayReference.weekdaySampleSize
            : sundayFallbackReference.fallbackSampleSize,
          shortSampleSize: sundaySideReference.matchedRecords.length,
          longSampleSize: sundaySideReference.longMatchedRecords.length,
          medianCount: sundaySideMedian?.adoptedMedianCount,
          shortMedianCount: sundaySideMedian?.shortMedianCount,
          longMedianCount: sundaySideMedian?.longMedianCount,
          medianDownGuardApplied: sundaySideMedian?.medianDownGuardApplied,
          ...(useSundayWeekday
            ? {}
            : { fallbackReason: "insufficient_sunday_history" as const }),
        },
      },
    },
    referenceMedian,
  };
}

/** Format captured evidence only; this never calculates fresh history. */
export function getThreeDayHolidayMiddleReferenceDetailLines(
  reference: NonNullable<AreaCountRecommendation["threeDayHolidayMiddleReference"]>,
  requiredSampleSize: number,
): string[] {
  const sunday = reference.sundayReference;
  const usesSundayWeekday = sunday?.source === "weekday";
  const sundayFallbackGroup = reference.sundayFallbackWeekdayGroup ?? "火木日";
  const sundayFallbackSampleSize = sundayFallbackGroup === "日月火"
    ? reference.sundayMondayTuesdaySampleSize ?? 0
    : reference.fireThursdaySundaySampleSize ?? 0;
  const sundayFallbackMedianCount = sundayFallbackGroup === "日月火"
    ? reference.sundayMondayTuesdayMedianCount
    : reference.fireThursdaySundayMedianCount;
  const sundaySideLabel = usesSundayWeekday ? "通常の日曜" : sundayFallbackGroup;
  const sundaySideMedian = usesSundayWeekday
    ? sunday?.medianCount
    : sundayFallbackMedianCount;
  const friday = reference.fridayReference;
  const fridaySideLabel = friday ? "通常の金曜" : "金土";
  const fridaySideMedian = friday ? friday.medianCount : reference.fridaySaturdayMedianCount;
  const medianCount = reference.adoptedSource === "both"
    ? sundaySideMedian !== undefined && fridaySideMedian !== undefined
      ? (sundaySideMedian + fridaySideMedian) / 2
      : undefined
    : reference.adoptedSource === "金土" || reference.adoptedSource === "金"
      ? fridaySideMedian
      : reference.adoptedSource === "日" || reference.adoptedSource === "火木日" || reference.adoptedSource === "日月火"
        ? sundaySideMedian
        : undefined;
  const showMedian = (value: number | undefined, sampleSize: number) =>
    value !== undefined
      ? `（採用基準 ${value}個）`
      : sampleSize < requiredSampleSize
        ? "（基準不足）"
        : "（採用基準の数値未保存）";
  const formatMedian = (value: number | undefined) => value === undefined
    ? "数値未保存"
    : `${value}個`;
  const lines = sunday
    ? [
        `通常の日曜の記録：${sunday.weekdaySampleSize}/${requiredSampleSize}件${usesSundayWeekday ? showMedian(sunday.medianCount, sunday.sampleSize) : ""}`,
        ...(!usesSundayWeekday
          ? [
              `通常の日曜の記録が足りないため、${sundayFallbackGroup}へフォールバックします。`,
              `${sundayFallbackGroup}の記録：${sundayFallbackSampleSize}/${requiredSampleSize}件${showMedian(sundayFallbackMedianCount, sundayFallbackSampleSize)}`,
            ]
          : [
              `日曜の短期中央値：${formatMedian(sunday.shortMedianCount)}（直近${sunday.shortSampleSize}件）`,
              `日曜の長期中央値：${formatMedian(sunday.longMedianCount)}（最大${sunday.longSampleSize}件）`,
              ...(sunday.medianDownGuardApplied
                ? [sunday.medianCount === undefined
                    ? "日曜の基準を下げすぎないようにした記録があります（採用基準の数値未保存）。"
                    : `日曜の短期が長期より少ないため、基準を下げすぎないように${sunday.medianCount}個を採用。`]
                : []),
            ]),
      ]
    : [`${sundayFallbackGroup}の記録：${sundayFallbackSampleSize}/${requiredSampleSize}件${showMedian(sundayFallbackMedianCount, sundayFallbackSampleSize)}`];
  if (friday) {
    lines.unshift("基準：金曜日と日曜日の中間");
    lines.push(...getNextHolidayWeekdayReferenceDetailLines(friday, "friday_side"));
  } else {
    const oldFridaySaturdaySampleSize = reference.fridaySaturdaySampleSize ?? 0;
    lines.push(`金土の記録：${oldFridaySaturdaySampleSize}/${requiredSampleSize}件${showMedian(reference.fridaySaturdayMedianCount, oldFridaySaturdaySampleSize)}`);
  }
  const adoptedLabel = reference.adoptedSource === "日"
    ? "通常の日曜"
    : reference.adoptedSource === "金"
      ? "通常の金曜"
      : reference.adoptedSource;
  lines.push(reference.adoptedSource === "none"
    ? `三連休中日は、日曜側と${fridaySideLabel}を別々に集計し、有効な基準ができるまで従来の履歴不足扱いにします。`
    : reference.adoptedSource === "both"
      ? medianCount === undefined
        ? `${sundaySideLabel}と${fridaySideLabel}を50対50で合成します（合成基準の数値未保存）。`
        : `${sundaySideLabel}と${fridaySideLabel}を50対50で合成し、採用基準を${medianCount}個とします。`
      : `${adoptedLabel}だけに有効な基準があるため${medianCount === undefined ? "、その基準を採用します（数値未保存）" : `、${medianCount}個を採用します`}。`);
  return lines;
}

function getDecreaseRecommendation(params: {
  records: ReadonlyMap<string, AreaCountRecord>;
  referenceCurrentRecords: AreaCountRecord[];
  date: string;
  areaId: AreaId;
  discountTime: DiscountTime;
  count: number;
}): DecreaseRecommendation {
  const requiredSampleSize = REQUIRED_SAMPLE_SIZE;
  const referenceOnly = params.discountTime === "17";
  const referenceEvidence = referenceOnly
    ? { mode: "reference_only_v1" as const, applied: false as const }
    : {};
  const previousDiscountTime = getPreviousDiscountTimeForDecrease({
    areaId: params.areaId,
    discountTime: params.discountTime,
  });

  if (!previousDiscountTime) {
    return {
      ...referenceEvidence,
      canUse: false,
      sampleSize: 0,
      requiredSampleSize,
      direction: "none",
      detailLines: ["減り方補正：この時刻・エリアでは使いません。"],
    };
  }

  const previousRecord = getLatestRecord(params.records, {
    date: params.date,
    areaId: params.areaId,
    discountTime: previousDiscountTime,
  });

  if (!previousRecord || previousRecord.count <= 0) {
    return {
      ...referenceEvidence,
      canUse: false,
      sampleSize: 0,
      requiredSampleSize,
      previousDiscountTime,
      ...(referenceOnly && previousRecord ? { previousCount: previousRecord.count } : {}),
      direction: "none",
      detailLines: [referenceOnly
        ? "減少率：15時の残数がないか0個のため算出できません。"
        : "減り方補正：前回時刻の残数がないため使いません。"],
    };
  }

  const currentDecreaseRate = (previousRecord.count - params.count) / previousRecord.count;

  if (referenceOnly && !isAreaCountDecreaseComparisonEligible(params)) {
    return {
      ...referenceEvidence,
      canUse: false,
      sampleSize: 0,
      requiredSampleSize,
      previousDiscountTime,
      previousCount: previousRecord.count,
      currentDecreaseRate,
      direction: "none",
      detailLines: ["減少率は当日の参考情報として表示し、履歴中央値とは比較しません。"],
    };
  }

  const historicalRates = params.referenceCurrentRecords.flatMap((record): number[] => {
    if (record.date === params.date) return [];

    const pairedPreviousRecord = getLatestRecord(params.records, {
      date: record.date,
      areaId: params.areaId,
      discountTime: previousDiscountTime,
    });

    if (!pairedPreviousRecord || pairedPreviousRecord.count <= 0) return [];
    return [(pairedPreviousRecord.count - record.count) / pairedPreviousRecord.count];
  }).slice(-SHORT_REFERENCE_RECORDS);

  if (historicalRates.length < requiredSampleSize) {
    return {
      ...referenceEvidence,
      canUse: false,
      sampleSize: historicalRates.length,
      requiredSampleSize,
      previousDiscountTime,
      previousCount: previousRecord.count,
      currentDecreaseRate,
      direction: "none",
      detailLines: [
        referenceOnly
          ? `減少率の比較：過去データ ${historicalRates.length}/${requiredSampleSize}件のため履歴不足。自動判定には反映しません。`
          : `減り方補正：過去データ ${historicalRates.length}/${requiredSampleSize}件のため、今回は補正なし。`,
      ],
    };
  }

  const medianDecreaseRate = getMedianFloat(historicalRates);
  let direction: DecreaseAdjustmentDirection = "none";
  // Binary floating point may place an exact 17:00 20pt boundary one ulp away
  // (for example 0.4 + 0.2). Keep the existing 19:30 comparison unchanged.
  const comparisonTolerance = params.discountTime === "17" ? Number.EPSILON : 0;
  if (currentDecreaseRate <= medianDecreaseRate - DECREASE_RATE_THRESHOLD + comparisonTolerance) {
    direction = "more_many";
  } else if (currentDecreaseRate >= medianDecreaseRate + DECREASE_RATE_THRESHOLD - comparisonTolerance) {
    direction = "more_few";
  }

  const formatPercent = (value: number) => `${Math.round(value * 100)}%`;

  return {
    ...referenceEvidence,
    canUse: true,
    sampleSize: historicalRates.length,
    requiredSampleSize,
    previousDiscountTime,
    previousCount: previousRecord.count,
    currentDecreaseRate,
    medianDecreaseRate,
    direction,
    detailLines: [
      `減り方：前回${previousRecord.count}個 → 今回${params.count}個（${formatPercent(currentDecreaseRate)}減）`,
      `過去の減り方中央値：${formatPercent(medianDecreaseRate)}減（同条件${historicalRates.length}件）`,
      referenceOnly
        ? `減少率の比較：${getDecreaseRateAssessment({ canUse: true, direction })}（参考情報。自動判定には反映しません）。`
        : direction === "more_many"
        ? "過去より減りが悪いため、1段階多い側へ補正。"
        : direction === "more_few"
        ? "過去より減りが良いため、1段階少ない側へ補正。"
        : "減り方は標準範囲のため、補正なし。",
    ],
  };
}

export function getAreaCountRecommendation(params: {
  records: readonly AreaCountRecord[];
  preparedPopulation?: AreaCountCalculationPopulation;
  areaId: AreaId | null;
  discountTime: DiscountTime | null | undefined;
  weekday: number | null | undefined;
  date: string | null | undefined;
  demandCycle?: DemandCycle | null;
  applyObonRule?: boolean;
  count: number;
}): AreaCountRecommendation {
  const requiredSampleSize = REQUIRED_SAMPLE_SIZE;
  const demandCycle = normalizeDemandCycle(params.demandCycle);
  const count = Math.max(0, Math.round(params.count));

  if (
    params.weekday === null ||
    params.weekday === undefined ||
    !params.date ||
    !isAreaCountAssistTarget({
      areaId: params.areaId,
      discountTime: params.discountTime,
    })
  ) {
    return {
      status: "disabled",
      demandCycle,
      count,
      sampleSize: 0,
      requiredSampleSize,
      matchedRecords: [],
      summaryText: "このエリア・時刻ではエリア残数判定は使いません。",
      detailLines: [],
    };
  }

  const areaId = params.areaId as AreaId;
  const discountTime = params.discountTime as AreaCountDiscountTime;
  const date = params.date as string;
  const actualWeekday = getActualWeekdayLabel(params.weekday);
  const nextHolidaySelection = getNextHolidayWeekdayReference(date, discountTime);
  const useLongHolidayMiddleReference =
    discountTime === "17" && isLongHolidayMiddle(date);
  // Override today's reference only. Historical record grouping/normalization
  // stays unchanged so adopting this rule does not reclassify saved history.
  const actualWeekdayGroup = useLongHolidayMiddleReference
    ? "金土"
    : getAreaCountComparisonFallbackWeekdayGroup({
    weekday: params.weekday,
    discountTime,
    date,
    applyObonRule: params.applyObonRule,
  });
  const comparisonWeekdayGroup = getAreaCountComparisonWeekdayGroup({
    weekday: params.weekday,
    discountTime,
    date,
    applyObonRule: params.applyObonRule,
  });
  const useHolidayBeforeNormalWeekdayReference =
    actualWeekdayGroup === "翌日平日祝日";
  const useObonReference =
    params.applyObonRule !== false && isObonDate(date);
  const forceFallbackWeekdayGroup = useLongHolidayMiddleReference || shouldForceAreaCountFallbackWeekdayGroup({
    weekday: params.weekday,
    date,
    applyObonRule: params.applyObonRule,
  });
  // エリア判定の比較サンプルは「今日より前」の履歴だけを使う。
  // 同じ日・同じエリア・同じ時刻で複数記録がある場合は、最新の1件だけを採用する。
  // Explicit preparation lets repeated count/render calls reuse the normalized
  // immutable population. Compatibility calls prepare fresh, including when a
  // caller mutates its input array in place between calls.
  const preparedData = (params.preparedPopulation
    ? preparedAreaCountPopulations.get(params.preparedPopulation)
    : undefined) ?? preparedAreaCountPopulations.get(
    prepareAreaCountCalculationPopulation(params.records),
  )!;
  const calculationRecords = preparedData.recordsByAreaTime
    .get(areaId)?.get(discountTime) ?? [];
  const historicalRecords = getHistoricalAreaCountRecords(
    calculationRecords,
    date,
  );
  // Both rolling windows use the same year-round population. Their existing
  // comparison-condition selection takes the latest 16/52 records below.
  const shortReferenceRecords = historicalRecords;
  const longReferenceRecords = historicalRecords;
  const nextHolidayResult = nextHolidaySelection === "friday" || nextHolidaySelection === "sunday"
    ? getNextHolidayReference({
        shortRecords: shortReferenceRecords,
        longRecords: longReferenceRecords,
        areaId,
        discountTime,
      }, nextHolidaySelection === "friday" ? "金" : "日")
    : null;
  const middleReferenceResult = actualWeekdayGroup === "三連休中日"
    ? getThreeDayHolidayMiddleReference({
        shortRecords: shortReferenceRecords,
        longRecords: longReferenceRecords,
        areaId,
        discountTime,
        actualWeekday,
        useOrdinaryFriday: nextHolidaySelection === "friday_sunday_middle",
      })
    : null;
  const standardReference = getReferenceRecords({
    shortRecords: shortReferenceRecords,
    longRecords: longReferenceRecords,
    areaId,
    discountTime,
    actualWeekday,
    fallbackWeekdayGroup: comparisonWeekdayGroup,
    forceFallbackWeekdayGroup:
      forceFallbackWeekdayGroup || useHolidayBeforeNormalWeekdayReference,
  });
  // Obon-only records can share the saved group label, but this rule requires
  // a legal/observed holiday and applies only to the active 15/17 checkpoints.
  const holidayReferenceResult =
    (discountTime === "15" || discountTime === "17") &&
    isHolidayBeforeNormalWeekday(date)
      ? getHolidayBeforeNormalWeekdayReference({
          shortRecords: shortReferenceRecords,
          longRecords: longReferenceRecords,
          areaId,
          discountTime,
          fallbackReference: standardReference,
        })
      : null;
  const reference: ReferenceRecords = nextHolidayResult?.reference ??
    middleReferenceResult?.reference ??
    holidayReferenceResult?.reference ??
    (useHolidayBeforeNormalWeekdayReference
      ? {
          ...standardReference,
          comparisonMode: "holiday_before_normal_weekday",
        }
      : standardReference);
  // Recommendation results remain independent mutable copies, as in 9-36;
  // changing a returned record cannot affect the next prepared calculation.
  const matchedRecords = reference.matchedRecords.map(cloneAreaCountRecord);
  const { comparisonMode } = reference;
  const holidayReference = reference.holidayBeforeNormalWeekdayReference;
  const nextHolidayReference = reference.nextHolidayWeekdayReference;
  // Obon-only final days retain their existing group rule, separate from the
  // legal-holiday Sunday-first evidence. Missing old evidence stays missing.
  const comparisonGroupEvidence = comparisonMode === "holiday_before_normal_weekday" &&
    discountTime === "17" && !holidayReference
    ? { comparisonWeekdayGroup }
    : {};
  const decreaseRecommendation = discountTime !== "20"
    ? getDecreaseRecommendation({
        records: preparedData.recordsByObservation,
        referenceCurrentRecords: matchedRecords,
        date,
        areaId,
        discountTime,
        count,
      })
    : undefined;

  if (!reference.hasValidReference) {
    const middleReference = reference.threeDayHolidayMiddleReference;
    return {
      status: "insufficient",
      demandCycle,
      count,
      sampleSize: matchedRecords.length,
      requiredSampleSize,
      matchedRecords,
      actualWeekday,
      actualWeekdayGroup,
      ...comparisonGroupEvidence,
      comparisonMode,
      ...(nextHolidayReference ? { nextHolidayWeekdayReference: nextHolidayReference } : {}),
      threeDayHolidayMiddleReference: middleReference,
      ...(holidayReference ? { holidayBeforeNormalWeekdayReference: holidayReference } : {}),
      ...(discountTime === "17" ? { decreaseRecommendation } : {}),
      summaryText: `過去データ ${matchedRecords.length}/${requiredSampleSize}件`,
      detailLines: comparisonMode === "three_day_holiday_middle" && middleReference
        ? [
            `今日の曜日：${actualWeekday}`,
            ...getThreeDayHolidayMiddleReferenceDetailLines(middleReference, requiredSampleSize),
            `今回の${count}個も、判定後に履歴へ保存されます。`,
          ]
        : nextHolidayReference
          ? [
              `今日の曜日：${actualWeekday}`,
              ...getNextHolidayWeekdayReferenceDetailLines(nextHolidayReference),
              `今回の${count}個も、判定後に履歴へ保存されます。`,
            ]
          : holidayReference
            ? [
                `今日の曜日：${actualWeekday}`,
                ...getHolidayBeforeNormalWeekdayReferenceDetailLines(holidayReference),
                `今回の${count}個も、判定後に履歴へ保存されます。`,
              ]
            : [
                `今日の曜日：${actualWeekday}`,
                `同じ曜日の記録：${reference.weekdaySampleSize}/${requiredSampleSize}件`,
                `暫定グループ（${comparisonWeekdayGroup}）の記録：${reference.fallbackSampleSize}/${requiredSampleSize}件`,
                useHolidayBeforeNormalWeekdayReference
                  ? useObonReference
                    ? "今日はお盆で明日は平日のため、日曜日と同じ残数基準で判定します。"
                    : "今日は祝日で明日は平日のため、日曜日と同じ残数基準で判定します。"
                  : reference.forceFallbackWeekdayGroup
                    ? useObonReference
                      ? "お盆のため、通常曜日データではなく暫定グループで判定します。"
                      : "祝日まわりのため、通常曜日データではなく暫定グループで判定します。"
                    : "同じエリア・同じ時刻・同じ曜日の記録を優先し、足りない時だけ暫定グループで判定します。",
                `今回の${count}個も、判定後に履歴へ保存されます。`,
              ],
    };
  }

  const referenceMedian = nextHolidayResult?.referenceMedian ??
    middleReferenceResult?.referenceMedian ??
    holidayReferenceResult?.referenceMedian ?? getGuardedReferenceMedian({
    shortRecords: matchedRecords,
    longRecords: reference.longMatchedRecords,
    comparisonMode: comparisonMode as Exclude<
      AreaCountComparisonMode,
      "three_day_holiday_middle"
    >,
  });
  if (!referenceMedian) {
    throw new Error("有効な残数比較基準がありません。");
  }
  const medianCount = referenceMedian.adoptedMedianCount;
  const baseEvaluationInfo = getEvaluationFromCount({
    count,
    referenceCount: medianCount,
  });
  const middleReference = reference.threeDayHolidayMiddleReference;
  const comparisonConditionLine = comparisonMode === "weekday"
    ? nextHolidayReference
      ? `比較条件：通常の${nextHolidayReference.weekday === "金" ? "金曜" : "日曜"}単体`
      : `比較条件：同じ曜日（${actualWeekday}）`
    : comparisonMode === "three_day_holiday_middle"
      ? middleReference?.fridayReference
        ? "比較条件：金曜日と日曜日の中間"
      : middleReference?.adoptedSource === "both"
        ? `比較条件：${middleReference.sundayReference?.source === "weekday" ? "通常の日曜" : middleReference.sundayFallbackWeekdayGroup ?? "火木日"}と金曜・土曜の中間`
        : `比較条件：${middleReference?.adoptedSource === "日" ? "通常の日曜" : middleReference?.adoptedSource === "金土" ? "金曜・土曜" : middleReference?.sundayFallbackWeekdayGroup ?? "火木日"}（有効な基準のみ採用）`
      : comparisonMode === "holiday_before_normal_weekday"
        ? holidayReference
          ? holidayReference.source === "weekday"
            ? "比較条件：通常の日曜単体"
            : `比較条件：代替グループ（${holidayReference.fallbackWeekdayGroup}）`
          : `比較条件：日曜日と同じ基準（${comparisonWeekdayGroup}）`
        : `比較条件：暫定グループ（${comparisonWeekdayGroup}）`;
  const referenceSelectionLines = comparisonMode === "three_day_holiday_middle" && middleReference
    ? getThreeDayHolidayMiddleReferenceDetailLines(middleReference, requiredSampleSize)
    : nextHolidayReference
      ? getNextHolidayWeekdayReferenceDetailLines(nextHolidayReference)
    : holidayReference
      ? getHolidayBeforeNormalWeekdayReferenceDetailLines(holidayReference)
      : [
        `同じ曜日の記録：${reference.weekdaySampleSize}/${requiredSampleSize}件`,
        useHolidayBeforeNormalWeekdayReference
          ? useObonReference
            ? "今日はお盆で明日は平日のため、日曜日と同じ残数基準を採用。"
            : "今日は祝日で明日は平日のため、日曜日と同じ残数基準を採用。"
          : reference.forceFallbackWeekdayGroup
            ? useObonReference
              ? "お盆のため、通常曜日データではなく暫定グループを採用。"
              : "祝日まわりのため、通常曜日データではなく暫定グループを採用。"
            : "通常日は同じ曜日の記録を優先し、足りない時だけ暫定グループを採用。",
        comparisonMode === "weekday"
          ? `短期中央値：${referenceMedian.shortMedianCount}個（直近${matchedRecords.length}件）`
          : `暫定中央値：${referenceMedian.shortMedianCount}個（直近${matchedRecords.length}件）`,
        comparisonMode === "weekday"
          ? `長期中央値：${referenceMedian.longMedianCount}個（最大${reference.longMatchedRecords.length}件）`
          : "暫定グループは短期中央値で判定",
        referenceMedian.medianDownGuardApplied
          ? `短期が長期より少ないため、基準を下げすぎないように${medianCount}個で判定。`
          : `採用基準：${medianCount}個`,
      ];

  if (discountTime === "20") {
    const suggestedEvaluation = baseEvaluationInfo.evaluation;
    const areaRateAdjustment = evaluationToRateAdjustment(suggestedEvaluation);
    const finalTierDirection =
      suggestedEvaluation === "many" || suggestedEvaluation === "slightly_many"
        ? "中央値より上寄りのため、最終値引基準をC側へ1段階補正します。"
        : suggestedEvaluation === "few" || suggestedEvaluation === "slightly_few"
        ? "中央値より下寄りのため、最終値引基準をA側へ1段階補正します。"
        : "中央値付近のため、天候・曜日で決まった最終値引基準をそのまま使います。";

    return {
      status: "ready",
      demandCycle,
      count,
      sampleSize: matchedRecords.length,
      requiredSampleSize,
      matchedRecords,
      actualWeekday,
      actualWeekdayGroup,
      ...comparisonGroupEvidence,
      comparisonMode,
      threeDayHolidayMiddleReference: middleReference,
      medianCount,
      shortMedianCount: referenceMedian.shortMedianCount,
      longMedianCount: referenceMedian.longMedianCount,
      shortSampleSize: matchedRecords.length,
      longSampleSize: reference.longMatchedRecords.length,
      medianDownGuardApplied: referenceMedian.medianDownGuardApplied,
      smallDifferenceThreshold: baseEvaluationInfo.smallDifferenceThreshold,
      largeDifferenceThreshold: baseEvaluationInfo.largeDifferenceThreshold,
      lowerLargeThreshold: baseEvaluationInfo.lowerLargeThreshold,
      lowerSmallThreshold: baseEvaluationInfo.lowerSmallThreshold,
      upperSmallThreshold: baseEvaluationInfo.upperSmallThreshold,
      upperLargeThreshold: baseEvaluationInfo.upperLargeThreshold,
      baseEvaluation: suggestedEvaluation,
      suggestedEvaluation,
      suggestedJudge: evaluationToLegacyJudge(suggestedEvaluation),
      areaRateAdjustment,
      summaryText: finalTierDirection,
      detailLines: [
        `今日の曜日：${actualWeekday}`,
        comparisonConditionLine,
        ...referenceSelectionLines,
        `中央値より下寄り：${baseEvaluationInfo.lowerSmallThreshold}個以下`,
        `中央値付近：${baseEvaluationInfo.lowerSmallThreshold + 1}〜${baseEvaluationInfo.upperSmallThreshold - 1}個`,
        `中央値より上寄り：${baseEvaluationInfo.upperSmallThreshold}個以上`,
        `今回：${count}個`,
      ],
    };
  }

  let suggestedEvaluation = baseEvaluationInfo.evaluation;
  if (discountTime !== "17" && decreaseRecommendation?.direction === "more_many") {
    suggestedEvaluation = scoreToEvaluation(getEvaluationScore(suggestedEvaluation) + 1);
  } else if (discountTime !== "17" && decreaseRecommendation?.direction === "more_few") {
    suggestedEvaluation = scoreToEvaluation(getEvaluationScore(suggestedEvaluation) - 1);
  }

  const areaRateAdjustment = evaluationToRateAdjustment(suggestedEvaluation);

  return {
    status: "ready",
    demandCycle,
    count,
    sampleSize: matchedRecords.length,
    requiredSampleSize,
    matchedRecords,
    actualWeekday,
    actualWeekdayGroup,
    ...comparisonGroupEvidence,
    comparisonMode,
    ...(nextHolidayReference ? { nextHolidayWeekdayReference: nextHolidayReference } : {}),
    threeDayHolidayMiddleReference: middleReference,
    ...(holidayReference ? { holidayBeforeNormalWeekdayReference: holidayReference } : {}),
    medianCount,
    shortMedianCount: referenceMedian.shortMedianCount,
    longMedianCount: referenceMedian.longMedianCount,
    shortSampleSize: matchedRecords.length,
    longSampleSize: reference.longMatchedRecords.length,
    medianDownGuardApplied: referenceMedian.medianDownGuardApplied,
    smallDifferenceThreshold: baseEvaluationInfo.smallDifferenceThreshold,
    largeDifferenceThreshold: baseEvaluationInfo.largeDifferenceThreshold,
    lowerLargeThreshold: baseEvaluationInfo.lowerLargeThreshold,
    lowerSmallThreshold: baseEvaluationInfo.lowerSmallThreshold,
    upperSmallThreshold: baseEvaluationInfo.upperSmallThreshold,
    upperLargeThreshold: baseEvaluationInfo.upperLargeThreshold,
    baseEvaluation: baseEvaluationInfo.evaluation,
    suggestedEvaluation,
    suggestedJudge: evaluationToLegacyJudge(suggestedEvaluation),
    areaRateAdjustment,
    decreaseRecommendation,
    summaryText: `おすすめ：${evaluationText(suggestedEvaluation)}（表示値引率 ${formatRateAdjustment(areaRateAdjustment)}）`,
    detailLines: [
      `今日の曜日：${actualWeekday}`,
      comparisonConditionLine,
      ...referenceSelectionLines,
      `少ない：${baseEvaluationInfo.lowerLargeThreshold}個以下 / やや少ない：${baseEvaluationInfo.lowerSmallThreshold}個以下`,
      `やや多い：${baseEvaluationInfo.upperSmallThreshold}個以上 / 多い：${baseEvaluationInfo.upperLargeThreshold}個以上`,
      `今回：${count}個`,
      `残数判定：${evaluationText(baseEvaluationInfo.evaluation)}`,
      ...(decreaseRecommendation?.detailLines ?? []),
    ],
  };
}
