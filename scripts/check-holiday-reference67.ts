import assert from "node:assert/strict";
import {
  buildAreaCountDecisionBasis,
  getActualWeekdayLabel,
  getAreaCountFallbackWeekdayGroup,
  getAreaCountRecommendation,
  getThreeDayHolidayMiddleReferenceDetailLines,
  normalizeAreaCountDecisionBasis,
  type AreaCountRecord,
  type AreaCountRecommendation,
} from "../src/domain/areaCountHistory.ts";
import { buildSessionAnalysisCalendarContext, normalizeAnalysisCalendarContext } from "../src/domain/analysisMetadata.ts";
import { buildRemoteAreaCountRow, normalizeRemoteAreaCountRows } from "../src/domain/areaCountRemoteStorage.ts";
import { getNormalTimeRatePercentages } from "../src/domain/discount.ts";
import { createDefaultHourlyForecasts, resolveWeatherInputForDiscount } from "../src/domain/hourlyWeather.ts";
import {
  addDaysToDateString,
  getCalendarWeekday,
  getNextHolidayWeekdayReference,
  isDayBeforeJapaneseHoliday,
  isJapaneseHolidayOrObserved,
  isLongHolidayMiddle,
  isThreeDayHolidayMiddle,
} from "../src/domain/japaneseHoliday.ts";
import { isObonDate } from "../src/domain/obon.ts";
import { buildNormalRateDecisionSnapshot } from "../src/domain/rateDecisionSnapshot.ts";
import { buildReview19ExportPayload, createInitialReview19Result } from "../src/domain/review19.ts";
import { buildReview19HistoryStatistics } from "../src/domain/review19Evaluation.ts";
import {
  getBasisGuideDisplay,
  getReferenceConditionLabel,
  getWeekdayBaseInfo,
} from "../src/domain/weekdayBase.ts";
import { createDailySessionSnapshot, createReview19DaySnapshot } from "../src/hooks/nebikiApp/sessionSnapshots.ts";
import { createInitialState } from "../src/hooks/nebikiApp/stateNormalization.ts";
import type { DemandCycle, DiscountTime, Review19Result, SessionDraft } from "../src/domain/types.ts";

const area = "bento_men";
const saturday = "2026-11-14";
const middle = "2026-11-22";
const weekday = (date: string) => getCalendarWeekday(date)!;
const clone = <T>(data: T): T => JSON.parse(JSON.stringify(data)) as T;
const weather = { hourlyForecasts: createDefaultHourlyForecasts(), afterRainSky: null };

function record(date: string, discountTime: DiscountTime, count: number, patch: Partial<AreaCountRecord> = {}): AreaCountRecord {
  const day = weekday(date);
  return {
    dataSchemaVersion: 3, appVersion: "2026.8.9-66", buildId: "build-holiday67-history",
    date, demandCycle: "normal", sessionStartedAt: `${date}T08:00:00.000Z`, recordedAt: `${date}T08:05:00.000Z`,
    areaId: area, discountTime, actualWeekday: getActualWeekdayLabel(day),
    actualWeekdayGroup: getAreaCountFallbackWeekdayGroup({ weekday: day, date, discountTime }),
    count, ...patch,
  };
}

function ordinaryDates(day: number, count: number, before = saturday): string[] {
  const dates: string[] = [];
  for (let date = addDaysToDateString(before, -1); dates.length < count; date = addDaysToDateString(date, -1)) {
    if (weekday(date) === day && !isJapaneseHolidayOrObserved(date) &&
        !isDayBeforeJapaneseHoliday(date) && !isThreeDayHolidayMiddle(date) &&
        !isLongHolidayMiddle(date) && !isObonDate(date)) {
      dates.push(date);
    }
  }
  return dates.reverse();
}

function records(day: number, counts: number[], time: DiscountTime, before = saturday): AreaCountRecord[] {
  return ordinaryDates(day, counts.length, before).map((date, index) =>
    record(date, time, counts[index]!, { demandCycle: index % 2 === 0 ? "normal" : "summer" }));
}

function recommend(date: string, discountTime: DiscountTime, history: AreaCountRecord[], count = 25, demandCycle: DemandCycle = "normal") {
  return getAreaCountRecommendation({ date, weekday: weekday(date), discountTime, areaId: area, count, records: history, demandCycle });
}

function assertSingle(result: AreaCountRecommendation, expectedWeekday: "金" | "日", count: number | undefined) {
  const ref = result.nextHolidayWeekdayReference;
  assert.ok(ref);
  assert.equal(result.comparisonMode, "weekday");
  assert.equal(ref.weekday, expectedWeekday);
  assert.equal(ref.requiredSampleSize, 3);
  assert.equal(ref.adopted, count !== undefined);
  assert.equal(result.status, count === undefined ? "insufficient" : "ready");
  assert.equal(result.medianCount, count);
  assert.equal(ref.medianCount, count);
  assert.ok(result.matchedRecords.every((entry) => entry.actualWeekday === expectedWeekday));
}

const cases: Array<{ name: string; run: () => void }> = [];
const test = (name: string, run: () => void) => cases.push({ name, run });

const matrix = [
  ["2026-11-13", "friday", "friday", "ordinary Friday followed by Saturday"],
  ["2026-11-14", "sunday", "friday", "ordinary Saturday followed by Sunday"],
  ["2026-11-02", "friday", "friday", "ordinary Monday before a legal Tuesday holiday"],
  ["2026-03-19", "friday", "friday", "weekday before Friday holiday"],
  ["2026-03-20", "sunday", "friday", "Friday holiday followed by Saturday"],
  ["2026-03-21", "sunday", "friday_sunday_middle", "Saturday middle of Friday holiday–Sunday"],
  ["2026-03-22", null, null, "Sunday final day of Friday holiday–Sunday"],
  ["2026-11-21", "sunday", "friday", "Saturday first day of Saturday–Monday holiday"],
  ["2026-11-22", "sunday", "friday_sunday_middle", "Sunday middle of Saturday–Monday holiday"],
  ["2026-11-23", null, null, "Monday holiday final day followed by weekday"],
  ["2026-09-19", "sunday", "friday", "first day of the five-day holiday run"],
  ["2026-09-20", "sunday", "friday", "second day of the five-day holiday run"],
  ["2026-09-22", "sunday", "friday", "penultimate day of the five-day holiday run"],
  ["2026-09-23", null, null, "last day of the five-day holiday run"],
  ["2026-10-12", null, null, "Monday holiday before a normal Tuesday"],
  ["2025-08-14", null, null, "next day is Obon only"],
  ["2025-08-15", "friday", "friday", "Obon-only weekday followed by Saturday"],
] as const;

for (const [date, afternoon, evening, title] of matrix) {
  test(`calendar and same-time reference: ${title}`, () => {
    for (const [time, expected] of [["15", afternoon], ["17", evening]] as const) {
      assert.equal(getNextHolidayWeekdayReference(date, time), expected);
      const history = [...records(5, [30, 30, 30], time, date), ...records(0, [20, 20, 20], time, date)];
      for (const demandCycle of ["normal", "summer"] as const) {
        const result = recommend(date, time, history, 25, demandCycle);
        const label = getReferenceConditionLabel({ date, weekday: weekday(date), discountTime: time, demandCycle });
        assert.equal(result.actualWeekday, getActualWeekdayLabel(weekday(date)), title);
        if (expected === "friday_sunday_middle") {
          assert.equal(result.medianCount, 25);
          assert.equal(result.threeDayHolidayMiddleReference?.fridayReference?.medianCount, 30);
          assert.equal(result.threeDayHolidayMiddleReference?.sundayReference?.medianCount, 20);
          assert.match(label, /・金曜日と日曜日の中間・17時$/u);
        } else if (expected !== null) {
          assertSingle(result, expected === "friday" ? "金" : "日", expected === "friday" ? 30 : 20);
          assert.match(label, expected === "friday" ? /・金曜日・/u : /・日曜日・/u);
          assert.doesNotMatch(label, /金曜日・土曜日/u);
        } else {
          assert.equal(result.nextHolidayWeekdayReference, undefined);
          if (isJapaneseHolidayOrObserved(date)) {
            assert.equal(result.comparisonMode, "holiday_before_normal_weekday");
            assert.equal(result.medianCount, 20);
            assert.match(label, /・日曜日・/u);
          }
        }
      }
    }
  });
}

for (const [time, day, expected] of [["15", 0, "日"], ["17", 5, "金"]] as const) {
  test(`${time}: two ${expected} records stay insufficient amid Saturday and other-area/time noise`, () => {
    const same = records(day, [10, 30], time);
    const SaturdayNoise = records(6, Array(30).fill(10000), time);
    const wrongArea = records(day, [18, 18, 18], time).map((entry) => ({ ...entry, areaId: "tempura" as const }));
    const wrongTime = records(day, [16, 16, 16], time === "15" ? "17" : "15");
    const before = recommend(saturday, time, [...same, ...SaturdayNoise, ...wrongArea, ...wrongTime]);
    assertSingle(before, expected, undefined);
    assert.equal(before.nextHolidayWeekdayReference?.sampleSize, 2);
    assert.equal(before.areaRateAdjustment, undefined);
    const [third] = records(day, [20, 20, 20], time);
    const full = [...same, third!, ...wrongArea, ...wrongTime];
    const base = recommend(saturday, time, full);
    assertSingle(base, expected, 20);
    assert.deepEqual(recommend(saturday, time, [...full, ...SaturdayNoise]), base);
  });
  test(`${time}: single weekday down guard keeps 30/10 histories at 28`, () => {
    const history = records(day, [...Array(36).fill(30), ...Array(16).fill(10)], time);
    const result = recommend(saturday, time, history);
    assertSingle(result, expected, 28);
    assert.equal(result.shortMedianCount, 10);
    assert.equal(result.longMedianCount, 30);
    assert.equal(result.medianDownGuardApplied, true);
    assert.equal(result.nextHolidayWeekdayReference?.medianDownGuardApplied, true);
  });
}

test("ordinary Friday keeps Friday→Saturday and rejects concrete holidays, Obon and captured specials", () => {
  const time = "17";
  const ordinary = records(5, [20, 20, 20], time);
  const proposedCapture = record("2026-11-06", time, 9000);
  const context = buildSessionAnalysisCalendarContext({
    date: proposedCapture.date, discountTime: time, weekday: 5, sessionStartedAt: proposedCapture.sessionStartedAt,
    manualWeekdayOverride: false, areaDecisionBases: [],
  })!;
  const capturedHoliday = { ...proposedCapture, calendarContext: { ...context, calendarCondition: "holiday" as const, isHoliday: true } };
  const noise = [
    record("2026-03-20", time, 9000),
    record("2026-08-14", time, 9000),
    record("2026-11-12", time, 9000, { actualWeekday: "金" }),
  ];
  // Three eligible records, including two confirmed ordinary Fridays before Saturday.
  const clean = ordinary.filter((entry) => entry.date !== capturedHoliday.date);
  if (clean.length !== 3) clean.unshift(records(5, [20, 20, 20, 20], time)[0]!);
  const result = recommend(saturday, time, [...clean, ...noise, capturedHoliday]);
  assertSingle(result, "金", 20);
  assert.equal(result.nextHolidayWeekdayReference?.sampleSize, 3);
  assert.ok(result.matchedRecords.every((entry) => !noise.some((bad) => bad.date === entry.date) && entry.date !== capturedHoliday.date));
});

test("three-day middle uses equal adopted medians, independent of unequal history and Saturday counts", () => {
  const history = [...records(5, [30, 30, 30], "17"), ...records(0, Array(9).fill(20), "17")];
  const result = recommend(middle, "17", [...history, ...records(6, Array(20).fill(9000), "17")]);
  const reference = result.threeDayHolidayMiddleReference!;
  assert.equal(result.medianCount, 25);
  assert.equal(reference.adoptedSource, "both");
  assert.equal(reference.fridayReference?.medianCount, 30);
  assert.equal(reference.fridaySaturdaySampleSize, undefined);
  assert.equal(reference.sundayReference?.medianCount, 20);
  assert.equal(reference.sundayReference?.source, "weekday");
  assert.match(getThreeDayHolidayMiddleReferenceDetailLines(reference, 3).join("\n"), /金曜/u);
});

for (const [fridayCount, sundayCount, mondayCount, expected, adopted] of [
  [3, 2, 6, 35, "both"], [2, 3, 0, 20, "日"], [3, 2, 0, 30, "金"],
  [2, 2, 6, 40, "日月火"], [2, 2, 0, undefined, "none"],
] as const) {
  test(`middle adoption: Fri ${fridayCount}, Sun ${sundayCount}, fallback peers ${mondayCount}`, () => {
    const history = [
      ...records(5, Array(fridayCount).fill(30), "17"),
      ...records(0, Array(sundayCount).fill(20), "17"),
      ...records(1, Array(mondayCount).fill(40), "17"),
      ...records(6, Array(8).fill(10000), "17"),
    ];
    const result = recommend(middle, "17", history);
    assert.equal(result.medianCount, expected);
    assert.equal(result.threeDayHolidayMiddleReference?.adoptedSource, adopted);
    assert.equal(result.threeDayHolidayMiddleReference?.fridayReference?.sampleSize, fridayCount);
    assert.equal(result.threeDayHolidayMiddleReference?.sundayReference?.source, sundayCount >= 3 ? "weekday" : "fallback_group");
    assert.equal(result.status, expected === undefined ? "insufficient" : "ready");
  });
}

function reviewHistory(history: AreaCountRecord[]): Review19Result[] {
  return history.map((entry) => ({
    ...createInitialReview19Result({ date: entry.date, demandCycle: entry.demandCycle, sessionStartedAt: entry.sessionStartedAt, reviewStartedAt: entry.recordedAt }),
    recordedAt: entry.recordedAt, reviewCompletedAt: entry.recordedAt,
    areaCounts: { [area]: entry.count }, areaCountRecordedAt: { [area]: entry.recordedAt },
  }));
}

test("Review19 changes only the existing middle and retains its Tue/Thu/Sun fallback and human decision", () => {
  const history = reviewHistory([
    ...records(5, [30, 30, 30], "19"), ...records(6, Array(6).fill(9000), "19"),
    ...records(0, [20, 20], "19"), ...records(2, Array(6).fill(40), "19"),
  ]);
  const before = clone(history);
  const common = { areaId: area, count: 25, demandCycle: "normal" as const, historicalRecords: history };
  const { autoEvaluationBasis: statistics } = buildReview19HistoryStatistics({ ...common, date: middle, weekday: 0 });
  assert.equal(statistics.medianCount, 35);
  assert.equal(statistics.threeDayHolidayMiddleReference?.fridayReference?.medianCount, 30);
  assert.equal(statistics.threeDayHolidayMiddleReference?.sundayReference?.source, "fallback_group");
  assert.equal(statistics.threeDayHolidayMiddleReference?.fireThursdaySundayMedianCount, 40);
  assert.equal(statistics.baseEvaluation, undefined);
  assert.equal(statistics.finalEvaluation, undefined);
  assert.equal(statistics.areaRateAdjustment, undefined);
  assert.deepEqual(history, before);
  const ordinary = buildReview19HistoryStatistics({ ...common, date: saturday, weekday: 6 }).autoEvaluationBasis;
  assert.equal(ordinary.threeDayHolidayMiddleReference, undefined);
  assert.equal(ordinary.nextHolidayWeekdayReference, undefined);
  assert.ok((ordinary.medianCount ?? 0) > 30, "ordinary Saturday still considers its own Review19 history");
});

test("legacy Friday/Saturday evidence is preserved by normalization", () => {
  const result = recommend(middle, "17", [...records(5, [30, 30, 30], "17"), ...records(0, [20, 20, 20], "17")]);
  const basis = buildAreaCountDecisionBasis({ recommendation: result });
  const legacy = {
    ...basis,
    threeDayHolidayMiddleReference: {
      fireThursdaySundaySampleSize: 3, fireThursdaySundayMedianCount: 20,
      fridaySaturdaySampleSize: 3, fridaySaturdayMedianCount: 30, adoptedSource: "both" as const,
    },
  };
  const restored = normalizeAreaCountDecisionBasis(clone(legacy));
  assert.deepEqual(clone(restored?.threeDayHolidayMiddleReference), legacy.threeDayHolidayMiddleReference);
  assert.match(getThreeDayHolidayMiddleReferenceDetailLines(restored!.threeDayHolidayMiddleReference!, 3).join("\n"), /金土/u);
});

test("new Friday holiday keeps actual 金 and Sunday comparison in area record, daily snapshot, and Review19 export", () => {
  const date = "2026-03-20";
  const time = "15";
  const result = recommend(date, time, records(0, [20, 20, 20], time, date), 25);
  assertSingle(result, "日", 20);
  const basis = buildAreaCountDecisionBasis({ recommendation: result, evaluationSource: "history", finalEvaluation: result.suggestedEvaluation, areaRateAdjustment: result.areaRateAdjustment });
  const draft: SessionDraft = {
    date, weekday: 5, discountTime: time, demandCycle: "normal", weather,
    manualWeekdayOverride: false, manualDiscountTimeOverride: false,
  };
  const startedAt = `${date}T06:00:00.000Z`;
  const capturedAt = `${date}T06:20:00.000Z`;
  const state = createInitialState(draft);
  state.session = { ...draft, startedAt, appVersion: "2026.8.9-67", dataSchemaVersion: 3, buildId: "build-holiday67" };
  state.screen = "done";
  const resolvedWeather = resolveWeatherInputForDiscount(weather, time);
  const weekdayBaseInfo = getWeekdayBaseInfo(5, time, resolvedWeather, date);
  const basisGuide = getBasisGuideDisplay({ ...draft, weather: resolvedWeather });
  const areaRateAdjustment = result.areaRateAdjustment!;
  const rateDecisionSnapshot = buildNormalRateDecisionSnapshot({
    confirmedAt: capturedAt, sessionDiscountTime: time, areaJudge: result.suggestedJudge!, areaRateAdjustment,
    weatherComfortAdjustmentPercent: weekdayBaseInfo.baseRateBonus, resolvedWeather, weekday: 5, date,
  });
  state.areaProgressMap[area] = {
    ...state.areaProgressMap[area], status: "completed", areaJudge: result.suggestedJudge!,
    areaCount: 25, areaCountEvaluation: result.suggestedEvaluation!, areaCountEvaluationSource: "history",
    areaCountDecisionBasis: basis, areaRateAdjustment, rateDecisionSnapshot, measurementStatus: "measured",
    measurementRecordedAt: capturedAt,
  };
  const daily = createDailySessionSnapshot({ capturedAt, state, resolvedWeather, weekdayBaseInfo, basisGuide, lateTimeBonus: 0, doneSummaryItems: [] })!;
  const context = daily.calendarContext!;
  assert.equal(context.actualWeekday, "金");
  assert.equal(context.individualAmountReference[0]?.referenceWeekday, 0);
  assert.equal(context.areaCountReference.find((item) => item.areaId === area)?.referenceWeekday, "日");
  assert.deepEqual(clone(normalizeAnalysisCalendarContext(clone(context))), clone(context));
  assert.deepEqual(clone(daily.areas[area].areaCountDecisionBasis), clone(basis));
  assert.deepEqual(daily.areas[area].rateDecisionSnapshot, rateDecisionSnapshot);
  const areaRecord = record(date, time, 25, { decisionBasis: basis, calendarContext: context });
  const [remote] = normalizeRemoteAreaCountRows([buildRemoteAreaCountRow(areaRecord)]);
  assert.equal(remote?.actualWeekday, "金");
  assert.deepEqual(clone(remote?.decisionBasis?.nextHolidayWeekdayReference), clone(basis.nextHolidayWeekdayReference));
  const daySnapshot = createReview19DaySnapshot({ capturedAt, date, demandCycle: "normal", areaCountRecords: [areaRecord], sessions: [daily] });
  const review = createInitialReview19Result({ date, demandCycle: "normal", sessionStartedAt: startedAt, reviewStartedAt: capturedAt });
  const payload = buildReview19ExportPayload({ exportedAt: capturedAt, records: [{ ...review, daySnapshot }] });
  const exported = JSON.stringify(payload);
  assert.match(exported, /"nextHolidayWeekdayReference":\{"weekday":"日","adopted":true/u);
  assert.match(exported, /"actualWeekday":"金"/u);
});

test("66→67 concrete difference: Saturday evening uses Friday 30 rather than Saturday 60", () => {
  const history = [...records(5, [30, 30, 30], "17"), ...records(6, [60, 60, 60], "17")];
  const result = recommend(saturday, "17", history, 45);
  assertSingle(result, "金", 30);
  assert.equal(result.suggestedEvaluation, "many");
  assert.equal(getReferenceConditionLabel({ date: saturday, weekday: 6, discountTime: "17" }), "11月・金曜日・17時");
  const rates = getNormalTimeRatePercentages({ discountTime: "17", weatherBonus: 0, areaJudge: result.suggestedJudge!, areaRateAdjustment: result.areaRateAdjustment });
  assert.deepEqual(rates, { manyRatePercent: 30, normalRatePercent: 20 });
});

let passed = 0;
for (const { name, run } of cases) {
  try {
    run();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (error) {
    console.error(`FAIL: ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}
console.log(`Holiday reference 67 checks: ${passed}/${cases.length} PASS`);
