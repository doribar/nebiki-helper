import assert from "node:assert/strict";
import { getNormalRoute } from "../src/domain/area.ts";
import { createDefaultHourlyForecasts, resolveWeatherInputForDiscount } from "../src/domain/hourlyWeather.ts";
import { createHumanEvaluationSelection, createReview19HumanEvaluationDetails } from "../src/domain/humanEvaluation.ts";
import {
  advanceReview19SourceUpdatedAt,
  appendReview19RecordInMemory,
  buildReview19DataQuality,
  cloneReview19Result,
  createInitialReview19Result,
  normalizeReview19Result,
} from "../src/domain/review19.ts";
import { canUseReview19CountInMultiDayAnalysis } from "../src/domain/review19AnalysisPolicy.ts";
import { buildReview19HistoryStatistics, prepareReview19HistoryPopulation } from "../src/domain/review19Evaluation.ts";
import { buildRemoteReview19Row, normalizeRemoteReview19Row } from "../src/domain/review19RemoteStorage.ts";
import { buildAllReview19DataExportPayload, buildDirectReview19DataExportPayload } from "../src/domain/separateDataExport.ts";
import type { AreaCountEvaluation, Review19Result, SessionDraft } from "../src/domain/types.ts";
import { getBasisGuideDisplay, getWeekdayBaseInfo } from "../src/domain/weekdayBase.ts";
import { createReview19StartState } from "../src/hooks/nebikiApp/review19Flow.ts";
import { createDailySessionSnapshot, createReview19DaySnapshot, selectLatestReview19DayCheck } from "../src/hooks/nebikiApp/sessionSnapshots.ts";
import { createInitialState, normalizeLoadedState } from "../src/hooks/nebikiApp/stateNormalization.ts";

const EXPORTED_AT = "2026-11-29T10:20:00.000Z";
const AREA = "bento_men";
const FLAGGED_DATE = "2026-11-08";
const UNFLAGGED_DATE = "2026-11-15";
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const tests: Array<{ name: string; run: () => void }> = [];
const test = (name: string, run: () => void) => tests.push({ name, run });

function draft(date: string, discountTime: "15" | "17"): SessionDraft {
  return {
    date, weekday: new Date(date + "T00:00:00Z").getUTCDay(), discountTime,
    demandCycle: "normal", manualWeekdayOverride: false, manualDiscountTimeOverride: false,
    weather: { hourlyForecasts: createDefaultHourlyForecasts(), afterRainSky: null },
  };
}

function sessionEvidence(date: string, time: "15" | "17", count: number) {
  const sessionDraft = draft(date, time);
  const { weekday } = sessionDraft;
  const state = createInitialState(sessionDraft);
  const capturedAt = `${date}T${time}:00:00+09:00`;
  state.session = { ...sessionDraft, startedAt: capturedAt };
  state.screen = "done";
  state.areaProgressMap[AREA] = {
    ...state.areaProgressMap[AREA], status: "completed", areaJudge: "few",
    areaCount: count, areaCountEvaluation: "slightly_few", measurementStatus: "measured",
    measurementRecordedAt: capturedAt, completedAt: capturedAt,
  };
  const resolvedWeather = resolveWeatherInputForDiscount(sessionDraft.weather, time);
  const snapshot = createDailySessionSnapshot({
    state, capturedAt, resolvedWeather, weekdayBaseInfo: getWeekdayBaseInfo(weekday, time, resolvedWeather, date),
    basisGuide: getBasisGuideDisplay({ date, weekday, discountTime: time, demandCycle: "normal", weather: resolvedWeather }),
    lateTimeBonus: 0, doneSummaryItems: [],
  });
  assert.ok(snapshot);
  return snapshot;
}

function recordedDay(params: {
  date: string;
  nightStaffDiscountApplied?: boolean;
  counts: [number, number, number];
  evaluation: Extract<AreaCountEvaluation, "few" | "many" | "normal">;
}): Review19Result {
  const { date, counts, evaluation } = params;
  const observedAt = `${date}T10:05:00.000Z`;
  const expectedAreaIds = getNormalRoute(date);
  const initial = createInitialReview19Result({
    date, demandCycle: "normal", sessionStartedAt: `${date}T08:00:00.000Z`,
    reviewStartedAt: `${date}T10:00:00.000Z`, expectedAreaIds,
  });
  const areaCounts: Review19Result["areaCounts"] = { [AREA]: counts[2] };
  const selection = createHumanEvaluationSelection(evaluation);
  assert.ok(selection);
  const areaEvaluations: Review19Result["areaEvaluations"] = {
    [AREA]: {
      humanEvaluation: evaluation,
      humanEvaluationDetails: createReview19HumanEvaluationDetails({
        selection, demandCycle: "normal", evaluatedAt: observedAt,
      }),
    },
  };
  const record: Review19Result = {
    ...initial,
    areaCounts,
    areaCountRecordedAt: { [AREA]: observedAt },
    areaEvaluations,
    reviewCompletedAt: observedAt,
    recordedAt: observedAt,
    sourceUpdatedAt: observedAt,
    dataQuality: buildReview19DataQuality({ date, expectedAreaIds, areaCounts, areaEvaluations, excludedAreaIds: [] }),
  };
  if (params.nightStaffDiscountApplied === undefined) delete record.nightStaffDiscountApplied;
  else record.nightStaffDiscountApplied = params.nightStaffDiscountApplied;

  const dayCheck = selectLatestReview19DayCheck([record], date);
  assert.ok(dayCheck);
  record.daySnapshot = createReview19DaySnapshot({
    date, demandCycle: "normal", capturedAt: observedAt,
    sessions: [sessionEvidence(date, "15", counts[0]), sessionEvidence(date, "17", counts[1])],
    areaCountRecords: [],
    review19Check: dayCheck,
  });
  record.productionAnalysis = record.daySnapshot.productionAnalysis;
  return record;
}

const flagged = recordedDay({ date: FLAGGED_DATE, nightStaffDiscountApplied: true, counts: [50, 40, 20], evaluation: "few" });
const unflagged = recordedDay({ date: UNFLAGGED_DATE, nightStaffDiscountApplied: false, counts: [60, 50, 35], evaluation: "many" });
const legacy = recordedDay({ date: UNFLAGGED_DATE, counts: [60, 50, 35], evaluation: "many" });
const allExport = (records: readonly Review19Result[]) => buildAllReview19DataExportPayload({ records, exportedAt: EXPORTED_AT });
const dayExport = (record: Review19Result) => buildDirectReview19DataExportPayload({ record, exportedAt: EXPORTED_AT });

function assertDay(record: Review19Result, flaggedDay: boolean, count: number, evaluation: string, raw9: number) {
  const check = record.daySnapshot?.review19Check;
  assert.ok(check);
  assert.equal(record.nightStaffDiscountApplied, flaggedDay);
  assert.equal(check.nightStaffDiscountApplied, flaggedDay);
  assert.equal(record.areaCounts[AREA], count);
  assert.equal(check.areaCounts[AREA], count);
  for (const areaEvaluations of [record.areaEvaluations, check.areaEvaluations]) {
    assert.equal(areaEvaluations?.[AREA]?.humanEvaluation, evaluation);
    assert.equal(areaEvaluations?.[AREA]?.humanEvaluationDetails?.humanEvaluationScore9, raw9);
  }
  assert.equal(record.productionAnalysis?.areas[AREA]?.checkpointScores["19"], raw9, "single-day production evidence stays readable");
  assert.deepEqual(record.excludedAreaIds, []);
  assert.deepEqual(check.excludedAreaIds, []);
}

test("single-day and all-days JSON keep both measured count and human observation for both days", () => {
  const before = JSON.stringify([flagged, unflagged]);
  const all = copy(allExport([flagged, unflagged]));
  assert.equal(all.count, 2);
  assert.equal(all.dataQuality.incompleteRecordCount, 2, "partial fixture is still independently measured for data quality");
  assertDay(all.records[0], true, 20, "few", 1);
  assertDay(all.records[1], false, 35, "many", 9);
  assertDay(copy(dayExport(flagged)).records[0], true, 20, "few", 1);
  assertDay(copy(dayExport(unflagged)).records[0], false, 35, "many", 9);
  assert.equal(JSON.stringify([flagged, unflagged]), before);
});

test("JSON rules let an external reader omit exactly the ineligible 19:00 inputs without zero-padding", () => {
  const all = copy(allExport([flagged, unflagged]));
  const rules = all.review19AnalysisRules;
  assert.deepEqual(rules, copy(dayExport(flagged)).review19AnalysisRules);
  assert.deepEqual(rules, copy(dayExport(unflagged)).review19AnalysisRules);
  assert.equal(rules.flagField, "nightStaffDiscountApplied");
  assert.match(rules.singleDayReview, /実測/);
  assert.match(rules.singleDayReview, /15時.*17時/);
  const policy = rules.multiDayAnalysis;
  assert.deepEqual(policy.alwaysEligible, ["count15", "count17", "decrease15To17"]);
  assert.deepEqual(policy.excludeOnFlaggedDays, ["count19", "decrease17To19", "decrease15To19"]);
  assert.deepEqual(policy.alwaysExclude, ["humanEvaluation19", "humanEvaluationScore19", "productionAnalysisUsingHumanEvaluation19"]);
  assert.equal(policy.excludedObservationTreatment, "omit_not_zero");
  function values(metric: (typeof policy.alwaysEligible | typeof policy.excludeOnFlaggedDays | typeof policy.alwaysExclude)[number]) {
    return all.records.flatMap((record) => {
      const excluded: readonly string[] = policy.alwaysExclude;
      const conditional: readonly string[] = policy.excludeOnFlaggedDays;
      if (excluded.includes(metric) || (record[rules.flagField] && conditional.includes(metric))) return [];
      const counts = [(["15", "17"] as const).map((time) =>
        record.daySnapshot?.sessions.find((item) => item.session.discountTime === time)?.areas[AREA]?.areaCount), record.areaCounts[AREA]];
      const [[count15, count17], count19] = counts as [[number, number], number];
      const point = (start: number, end: number) => ({ count: start - end, rate: (start - end) / start });
      switch (metric) {
        case "count15": return [count15];
        case "count17": return [count17];
        case "count19": return [count19];
        case "decrease15To17": return [point(count15, count17)];
        case "decrease17To19": return [point(count17, count19)];
        case "decrease15To19": return [point(count15, count19)];
        case "humanEvaluation19": return [record.areaEvaluations?.[AREA]?.humanEvaluation];
        case "humanEvaluationScore19": return [record.areaEvaluations?.[AREA]?.humanEvaluationDetails?.humanEvaluationScore9];
        case "productionAnalysisUsingHumanEvaluation19": return [record.productionAnalysis?.areas[AREA]];
      }
    });
  }
  assert.deepEqual(values("count15"), [50, 60]);
  assert.deepEqual(values("count17"), [40, 50]);
  assert.deepEqual(values("decrease15To17"), [{ count: 10, rate: 0.2 }, { count: 10, rate: 10 / 60 }]);
  assert.deepEqual(values("count19"), [35]);
  assert.deepEqual(values("decrease17To19"), [{ count: 15, rate: 0.3 }]);
  assert.deepEqual(values("decrease15To19"), [{ count: 25, rate: 25 / 60 }]);
  for (const metric of policy.alwaysExclude) assert.deepEqual(values(metric), []);
});

test("live Review19 reference history skips a flagged date in both optimized and fallback paths", () => {
  const first = recordedDay({ date: "2026-11-01", counts: [57, 48, 33], evaluation: "few" });
  const third = recordedDay({ date: "2026-11-22", counts: [65, 56, 41], evaluation: "normal" });
  assert.equal(prepareReview19HistoryPopulation([flagged, unflagged]).areaObservationCount, 1);
  const records = [first, flagged, unflagged, third];
  assert.equal(prepareReview19HistoryPopulation(records).areaObservationCount, 3);
  const args = { areaId: AREA, count: 20, date: "2026-11-29", weekday: 0, demandCycle: "normal" as const, historicalRecords: records };
  const normal = buildReview19HistoryStatistics(args).autoEvaluationBasis;
  const prepared = buildReview19HistoryStatistics({ ...args, preparedHistory: prepareReview19HistoryPopulation(records) }).autoEvaluationBasis;
  assert.deepEqual(normal, prepared);
  assert.equal(normal.sampleSize, 3);
  assert.equal(normal.medianCount, 35);
  assert.equal(flagged.areaCounts[AREA], 20);
});

test("legacy missing flag reads as eligible and materializes off only on export", () => {
  const before = JSON.stringify(legacy);
  const normalized = normalizeReview19Result(copy(legacy));
  assert.ok(normalized);
  assert.equal(Object.hasOwn(normalized, "nightStaffDiscountApplied"), false);
  assert.equal(Object.hasOwn(normalized.daySnapshot!.review19Check!, "nightStaffDiscountApplied"), false);
  assert.equal(canUseReview19CountInMultiDayAnalysis(normalized), true);
  assertDay(copy(allExport([normalized])).records[0], false, 35, "many", 9);
  assert.equal(JSON.stringify(legacy), before);
});

test("new day starts unchecked, same-day in-progress state restores a checked flag", () => {
  const date = "2026-11-16";
  const initial = createInitialState(draft(date, "17"));
  initial.session = { ...initial.sessionDraft, startedAt: date + "T08:00:00Z" };
  const started = createReview19StartState({
    currentState: initial, sourceState: initial, now: new Date(date + "T10:00:00Z"),
    snapshots: [], lastSessionWeather: null,
  });
  assert.ok(started.review19);
  assert.equal(started.review19.nightStaffDiscountApplied === true, false);
  started.review19.nightStaffDiscountApplied = true;
  assert.equal(normalizeLoadedState(copy(started), initial.sessionDraft).review19?.nightStaffDiscountApplied, true);
  const nextDate = "2026-11-17";
  const next = createInitialState(draft(nextDate, "17"));
  next.session = { ...next.sessionDraft, startedAt: nextDate + "T08:00:00Z" };
  const nextStarted = createReview19StartState({
    currentState: started, sourceState: next, now: new Date(nextDate + "T10:00:00Z"),
    snapshots: [], lastSessionWeather: null,
  });
  assert.equal(nextStarted.review19?.date, nextDate);
  assert.equal(nextStarted.review19?.nightStaffDiscountApplied === true, false);
});

test("recorded flag and correction restore only for an eligible same-day review", () => {
  const date = flagged.date;
  const current = createInitialState(draft(date, "17"));
  current.session = { ...current.sessionDraft, startedAt: flagged.sessionStartedAt };
  current.review19 = copy(flagged);
  current.review19.excludedAreaIds = getNormalRoute(date).filter((areaId) => areaId !== AREA);
  current.screen = "review19_done";
  const restored = normalizeLoadedState(copy(current), current.sessionDraft);
  assert.equal(restored.screen, "review19_done");
  assert.equal(restored.review19?.nightStaffDiscountApplied, true);

  current.screen = "review19";
  current.review19.nightStaffDiscountApplied = false;
  const correction = normalizeLoadedState(copy(current), current.sessionDraft);
  assert.equal(correction.screen, "review19");
  assert.equal(correction.review19?.nightStaffDiscountApplied, false);
  assert.equal(correction.review19?.areaCounts[AREA], 20);

  const nextDay = normalizeLoadedState(copy(current), draft("2026-11-09", "17"));
  assert.equal(nextDay.screen, "start");
  assert.equal(nextDay.review19, null);
});

test("a corrected flag replaces the same day, round-trips with the cloud payload and changes re-export eligibility", () => {
  const originalRemote = normalizeRemoteReview19Row(copy(buildRemoteReview19Row(flagged)), "normal");
  assert.ok(originalRemote);
  assertDay(originalRemote, true, 20, "few", 1);
  const corrected = copy(flagged);
  corrected.nightStaffDiscountApplied = false;
  corrected.daySnapshot!.review19Check!.nightStaffDiscountApplied = false;
  corrected.reviewCompletedAt = "2026-11-08T10:07:00.000Z";
  corrected.sourceUpdatedAt = advanceReview19SourceUpdatedAt(flagged, corrected.reviewCompletedAt);
  corrected.daySnapshot!.review19Check!.reviewCompletedAt = corrected.reviewCompletedAt;
  corrected.daySnapshot!.review19Check!.sourceUpdatedAt = corrected.sourceUpdatedAt;
  const loaded = normalizeRemoteReview19Row(copy(buildRemoteReview19Row(corrected)), "normal");
  assert.ok(loaded);
  assert.equal(loaded.sourceUpdatedAt, "2026-11-08T10:07:00.000Z");
  assert.equal(canUseReview19CountInMultiDayAnalysis(originalRemote), false);
  assert.equal(canUseReview19CountInMultiDayAnalysis(loaded), true);
  const records = appendReview19RecordInMemory({ currentRecords: [flagged, unflagged], recordToAdd: loaded });
  assert.equal(records.length, 2);
  assertDay(copy(allExport(records)).records[0], false, 20, "few", 1);
  assertDay(copy(dayExport(loaded)).records[0], false, 20, "few", 1);
  const cloned = cloneReview19Result(originalRemote);
  assert.ok(cloned);
  assertDay(copy(dayExport(cloned)).records[0], true, 20, "few", 1);
});

for (const [index, item] of tests.entries()) {
  item.run();
  console.log(`PASS ${index + 1}: ${item.name}`);
}
console.log(`Review19 night staff checks passed: ${tests.length}/${tests.length}`);
