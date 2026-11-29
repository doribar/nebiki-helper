import type { Review19Result } from "./types.ts";

export const REVIEW19_ANALYSIS_RULES = {
  version: 1,
  flagField: "nightStaffDiscountApplied",
  singleDayReview:
    "単日の振り返りでは、チェックの有無にかかわらず19時の実測残数と本人の判定を使う。チェック日は夜担当がすでに値引しており、19時の残り方を15時・17時の値引だけの結果とみなさない。",
  multiDayAnalysis: {
    alwaysEligible: ["count15", "count17", "decrease15To17"],
    excludeOnFlaggedDays: ["count19", "decrease17To19", "decrease15To19"],
    alwaysExclude: [
      "humanEvaluation19",
      "humanEvaluationScore19",
      "productionAnalysisUsingHumanEvaluation19",
    ],
    excludedObservationTreatment: "omit_not_zero",
    description:
      "チェック日は全エリアの19時残数（平均、中央値、曜日比較など）と、19時を終点にする減少数・減少率の母数から除く。0個として扱わない。チェックなし・項目なしの日は19時実測を使う。15時・17時の残数、最終採用判定、15→17時の減少は従来どおり使える。19時の本人判定、その点数、19時判定を含む製造量評価（productionAnalysis）は全日で集計に使わない。",
  },
} as const;

export function resolveReview19NightStaffDiscountApplied(
  record: Pick<Review19Result, "date" | "nightStaffDiscountApplied" | "daySnapshot">,
): boolean | undefined {
  if (typeof record.nightStaffDiscountApplied === "boolean") {
    return record.nightStaffDiscountApplied;
  }
  if (record.daySnapshot?.date !== record.date) return undefined;
  const nested = record.daySnapshot.review19Check?.nightStaffDiscountApplied;
  return typeof nested === "boolean" ? nested : undefined;
}

type Review19FlagSource = Pick<
  Review19Result,
  "date" | "nightStaffDiscountApplied" | "daySnapshot" | "review19Status" |
  "sourceUpdatedAt" | "recordedAt" | "reviewStartedAt" | "sessionStartedAt"
>;

function getFlagRevision(record: Review19FlagSource): number {
  for (const value of [record.sourceUpdatedAt, record.recordedAt, record.reviewStartedAt, record.sessionStartedAt]) {
    const timestamp = Date.parse(value ?? "");
    if (Number.isFinite(timestamp)) return timestamp;
  }
  return Number.NEGATIVE_INFINITY;
}

/** A business date has one flag even when legacy exports contain several copies or demand cycles. */
export function getReview19NightStaffDiscountByDate(
  records: readonly Review19FlagSource[],
): ReadonlyMap<string, boolean> {
  const latest = new Map<string, { applied: boolean; final: boolean; revision: number }>();
  for (const record of records) {
    if (record.review19Status === "not_applicable") continue;
    const applied = resolveReview19NightStaffDiscountApplied(record);
    if (applied === undefined) continue;
    const final = Boolean(record.recordedAt);
    const revision = getFlagRevision(record);
    const previous = latest.get(record.date);
    if (
      !previous ||
      (final && !previous.final) ||
      (final === previous.final && (
        revision > previous.revision ||
        (revision === previous.revision && applied)
      ))
    ) {
      latest.set(record.date, { applied, final, revision });
    }
  }
  return new Map([...latest].map(([date, flag]) => [date, flag.applied]));
}

export function canUseReview19CountInMultiDayAnalysis(
  record: Review19Result,
  flagByDate?: ReadonlyMap<string, boolean>,
): boolean {
  return (flagByDate?.get(record.date) ?? resolveReview19NightStaffDiscountApplied(record)) !== true;
}
