import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { buildAllDataExportPayload } from "../src/domain/allDataExport.ts";
import { buildAutomaticDayExportPayload } from "../src/domain/dayExport.ts";
import { getEarlyNextMinus5TargetDiscountTime } from "../src/domain/earlyNextMinus5.ts";
import {
  createDefaultHourlyForecasts,
  resolveWeatherInputForDiscount,
} from "../src/domain/hourlyWeather.ts";
import { buildNormalRateDecisionSnapshot } from "../src/domain/rateDecisionSnapshot.ts";
import {
  buildReview19ExportPayload,
  createInitialReview19Result,
} from "../src/domain/review19.ts";
import { REVIEW19_ANALYSIS_RULES } from "../src/domain/review19AnalysisPolicy.ts";
import type { Review19DaySnapshot } from "../src/domain/types.ts";
import {
  getNextDoneDiscountInfo,
  resolveDiscountTime,
} from "../src/hooks/nebikiApp/clock.ts";
import { useNebikiApp } from "../src/hooks/useNebikiApp.ts";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }
}

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: new MemoryStorage(),
});

function assertPublicHookContract(): void {
  function Probe() {
    const captured = useNebikiApp({ testNow: new Date(2026, 6, 21, 15, 0, 0) });
    assert.deepEqual(Object.keys(captured), ["state", "derived", "actions"]);
    assert.deepEqual(Object.keys(captured.state), [
      "screen",
      "session",
      "sessionDraft",
      "areaProgressMap",
      "normalFlowOrder",
      "currentAreaId",
      "lastReferenceAreaId",
      "currentFlow",
      "pendingDeferredAreaIds",
      "timeSwitchNotice",
      "finalTimeStep",
      "review19",
      "review19ExcludedAreaIds",
      "areaCountCorrection",
      "finalizedDayRecordId",
    ]);
    assert.deepEqual(Object.keys(captured.derived), [
      "currentAreaName",
      "weekdayText",
      "timeText",
      "basisGuide",
      "advanceDiscountInstruction",
      "weatherGuideText",
      "rateDisplay",
      "rateDisplayBeforeGlobalAdjustment",
      "globalDiscountAdjustmentPercent",
      "globalDiscountAdjustmentDate",
      "startGlobalDiscountAdjustmentPercent",
      "isResumingGlobalDiscountAdjustment",
      "finalGuide",
      "pendingBanner",
      "timeSwitchNotice",
      "lateSkipNotice",
      "showAfterRainRecoverySelector",
      "showBentoJudgeGuide",
      "areaCountAssistEnabled",
      "areaCountDecreaseDisplayContext",
      "areaCountSameItemLimit",
      "showDayBeforeHolidayNotice",
      "showThreeDayHolidayMiddleNotice",
      "showHolidayBeforeNormalWeekdayNotice",
      "weatherConfirmationPending",
      "weatherCorrectionRequestId",
      "areaJudgeSelection",
      "isResuming",
      "startButtonLabel",
      "canUndo",
      "undoNotice",
      "canChooseSkipTarget",
      "skipTargetOptions",
      "doneSummaryItems",
      "doneNextSessionInfo",
      "review19Items",
      "review19ReferenceLines",
      "review19ReferenceLabel",
      "editableAreaCounts",
      "dataExport",
      "cloudSync",
      "canStartReview19Manually",
      "demandCycle",
      "demandCycleLabel",
      "demandCycleBasisLabel",
      "canChangeDemandCycle",
      "demandCycleChangeBlockedReason",
    ]);
    assert.deepEqual(Object.keys(captured.actions), [
      "updateSessionDraft",
      "startSession",
      "requestWeatherConfirmation",
      "editWeatherInput",
      "confirmWeatherInput",
      "continueAfterAdvanceDiscount",
      "goBackOneScreen",
      "startEditingConditions",
      "undoLastAction",
      "markBentoJudgeGuideShown",
      "judgeCurrentArea",
      "applyAreaEvaluationAdjustment",
      "getCurrentAreaCountRecommendation",
      "skipCurrentArea",
      "chooseSkipTargetArea",
      "goToNextArea",
      "refreshRuntimeClock",
      "startAutoSkippedAreaCountOnly",
      "saveAutoSkippedAreaCount",
      "skipAutoSkippedAreaWithoutMeasurement",
      "processAutoSkippedAreaNormally",
      "advanceFinalTimeStep",
      "updateReview19AreaCount",
      "skipReview19Area",
      "setReview19NightStaffDiscountApplied",
      "editReview19NightStaffDiscount",
      "saveReview19NightStaffDiscount",
      "startReview19AfterWeather",
      "saveReview19",
      "startAreaCountCorrection",
      "exportAllReview19Data",
      "exportLatestReview19Data",
      "exportCompletedReview19Data",
      "startNextDoneSession",
      "syncLocalDataToSupabase",
      "getStorageUsageDiagnostic",
      "startReview19Manually",
      "resetApp",
      "changeDemandCycle",
      "changeGlobalDiscountAdjustment",
    ]);
    assert.equal(typeof captured.actions.refreshRuntimeClock, "function");
    assert.equal(captured.state.screen, "start");
    assert.equal(captured.state.sessionDraft.discountTime, "15");
    return createElement("span", null, "probe");
  }

  assert.equal(renderToString(createElement(Probe)), "<span>probe</span>");
}

function assertFacadeArchitectureGuards(): void {
  const projectRoot = fileURLToPath(new URL("..", import.meta.url));
  const source = readFileSync(`${projectRoot}/src/hooks/useNebikiApp.ts`, "utf8")
    .replaceAll("\r\n", "\n");
  const body = source.slice(source.indexOf("export function useNebikiApp"));

  // 9-16 intentionally changes the persistence facade. Characterize the
  // externally important gates instead of pinning the whole implementation.
  assert.match(body, /persistCompletedReview19LocalFirstAsync/);
  assert.match(body, /saveReview19ToHistoricalArchive/);
  assert.match(body, /initializeArchivedFinalizedDay/);
  assert.match(body, /getStorageUsageDiagnostic/);
  assert.doesNotMatch(body, /cleanupReview19Debug20260825/);
  assert.doesNotMatch(body, /saveReview19Records\(/);
  // 51 consolidated the rate-only clock. 54 adds one committed-state ref sync
  // so stale completion events are rejected before undo or persistence changes.
  assert.equal([...body.matchAll(/\buseEffect\(\(\) =>/g)].length, 24);
  assert.match(body, /const areaCompletionStateRef = useRef\(state\);\s*useEffect\(\(\) => \{\s*areaCompletionStateRef\.current = state;\s*\}, \[state\]\);/);
  const completionBlock = body.slice(body.indexOf("function goToNextArea"), body.indexOf("function goToNextArea") + 1900);
  assert.match(completionBlock, /const current = areaCompletionStateRef\.current/);
  assert.match(completionBlock, /current\.screen !== "rate_display"/);
  assert.match(completionBlock, /current\.areaProgressMap\[clickedAreaId\] !== clickedProgress/);
  assert.equal([...body.matchAll(/window\.setInterval\(/g)].length, 0);
  assert.equal([...body.matchAll(/startAlignedRuntimeClock\(/g)].length, 2);
  assert.match(body, /const nowMs = getRuntimeNowMs\(\)/);
}

function assertTimeBoundaries(): void {
  const at = (hour: number, minute: number) => new Date(2026, 6, 21, hour, minute, 0, 0);

  for (const [hour, minute, expected] of [
    [16, 39, "15"],
    [16, 40, "17"],
    [18, 24, "17"],
    [18, 25, "17"],
    [19, 24, "17"],
    [19, 25, "17"],
    [20, 24, "17"],
    [20, 25, "17"],
  ] as const) {
    assert.equal(resolveDiscountTime(at(hour, minute)), expected);
  }

  for (const [discountTime, hour, minute, canStart, target] of [
    ["15", 16, 39, false, "17"],
    ["15", 16, 40, true, "17"],
  ] as const) {
    const info = getNextDoneDiscountInfo(discountTime, at(hour, minute));
    assert.equal(info?.canStart, canStart);
    assert.equal(info?.targetDiscountTime, target);
  }
  for (const discountTime of ["17", "18", "19", "20"] as const) {
    assert.equal(getNextDoneDiscountInfo(discountTime, at(23, 59)), null);
  }

  for (const [discountTime, hour, minute, expected] of [
    ["17", 18, 0, "18"],
    ["17", 18, 24, "18"],
    ["17", 18, 25, "18"],
    ["17", 18, 30, "18"],
    ["17", 18, 40, "18"],
    ["17", 18, 54, "18"],
    ["18", 19, 0, "19"],
    ["18", 19, 24, "19"],
    ["18", 19, 25, null],
  ] as const) {
    assert.equal(
      getEarlyNextMinus5TargetDiscountTime({
        discountTime,
        manualDiscountTimeOverride: false,
        nowMs: at(hour, minute).getTime(),
      }),
      expected,
    );
  }
}

function assertExportJsonCharacterization(): void {
  const weather = {
    hourlyForecasts: createDefaultHourlyForecasts(),
    afterRainSky: null,
  };
  weather.hourlyForecasts["19"] = { weather: "rain", tempC: 12, windMs: 5 };
  const resolved = resolveWeatherInputForDiscount(weather, "18");
  const rate = buildNormalRateDecisionSnapshot({
    confirmedAt: "2026-07-21T09:50:00.000Z",
    sessionDiscountTime: "18",
    weatherComfortAdjustmentPercent: 10,
    areaJudge: "many",
    areaRateAdjustment: 5,
    resolvedWeather: resolved,
    weekday: 2,
    date: "2026-07-21",
  });
  const measured = {
    dataSchemaVersion: 3,
    appVersion: "fixture-app",
    buildId: "fixture-build",
    areaId: "bento_men",
    areaName: "bento",
    status: "completed",
    areaJudge: "many",
    areaCount: 12,
    areaCountEvaluation: "many",
    areaCountEvaluationSource: "history",
    areaRateAdjustment: 5,
    judgeText: "many",
    rateText: rate.displayedRateText,
    ratePercent: rate.displayedRatePercent,
    manyRateText: `${rate.displayedManyRatePercent}%`,
    manyRatePercent: rate.displayedManyRatePercent,
    normalRateText: `${rate.displayedNormalRatePercent}%`,
    normalRatePercent: rate.displayedNormalRatePercent,
    completedAt: rate.confirmedAt,
    rateDecisionSnapshot: rate,
    rateDecisionSnapshotStatus: "captured",
    measurementStatus: "measured",
    measurementRecordedAt: "2026-07-21T09:49:00.000Z",
    rateOrigin: "confirmed_now",
  };
  const missing = {
    areaId: "tempura",
    areaName: "tempura",
    status: "auto_skipped_late_time",
    areaJudge: null,
    judgeText: "early",
    rateText: "30%",
    ratePercent: 30,
    rateDecisionSnapshotStatus: "legacy_not_captured",
    measurementStatus: "not_measured",
    missingReason: "early_next_minus5_skipped",
    autoSkipKind: "early_next_minus5",
    sourceDiscountTime: "17",
    sourceSessionStartedAt: "2026-07-21T08:00:00.000Z",
    earlyDiscountCompletedAt: "2026-07-21T09:00:00.000Z",
    skipAcknowledgedAt: "2026-07-21T09:51:00.000Z",
    rateOrigin: "carried_from_early_discount",
  };
  const session = {
    version: 1,
    dataSchemaVersion: 3,
    appVersion: "fixture-app",
    buildId: "fixture-build",
    capturedAt: "2026-07-21T09:55:00.000Z",
    basisCapturedAt: "2026-07-21T09:55:00.000Z",
    sessionEndReason: "completed",
    rateLogicVersion: "time_basic_rate_v1",
    screen: "done",
    session: {
      dataSchemaVersion: 3,
      appVersion: "fixture-app",
      buildId: "fixture-build",
      date: "2026-07-21",
      weekday: 2,
      discountTime: "18",
      startedAt: "2026-07-21T09:30:00.000Z",
      manualWeekdayOverride: false,
      manualDiscountTimeOverride: false,
      weather,
      resolvedWeather: resolved,
    },
    basis: {
      rateLogicVersion: "time_basic_rate_v1",
      baseRateBonus: 10,
      lateTimeBonus: 0,
      totalRateBonus: 10,
      baseRateBonusReason: ["fixture-rain"],
      weekdaySummaryText: "fixture-basis",
    },
    areas: { bento_men: measured, tempura: missing },
    doneSummaryItems: [{
      areaId: "bento_men",
      areaName: "bento",
      judgeText: "many",
      rateText: rate.displayedRateText,
    }],
    currentAreaId: null,
    review19ExcludedAreaIds: [],
  };
  const day = {
    version: 1,
    dataSchemaVersion: 3,
    appVersion: "fixture-app",
    buildId: "fixture-build",
    capturedAt: "2026-07-21T11:30:00.000Z",
    date: "2026-07-21",
    rateLogicVersion: "time_basic_rate_v1",
    review19Status: "recorded",
    sessions: [session],
    areaCountRecords: [{
      dataSchemaVersion: 3,
      appVersion: "fixture-app",
      buildId: "fixture-build",
      date: "2026-07-21",
      sessionStartedAt: "2026-07-21T09:30:00.000Z",
      recordedAt: "2026-07-21T09:49:00.000Z",
      areaId: "bento_men",
      discountTime: "18",
      actualWeekday: "火",
      actualWeekdayGroup: "火木日",
      count: 12,
    }],
  } as unknown as Review19DaySnapshot;
  const review = createInitialReview19Result({
    date: "2026-07-22",
    sessionStartedAt: "2026-07-22T08:00:00.000Z",
  });
  review.recordedAt = "2026-07-22T10:00:00.000Z";
  review.areaCounts = { bento_men: 8 };
  review.areaCountRecordedAt = { bento_men: "2026-07-22T09:59:00.000Z" };
  const duplicate = {
    ...review,
    date: "2026-07-21",
    recordedAt: "2026-07-21T10:00:00.000Z",
  };
  const bundle = {
    automatic: buildAutomaticDayExportPayload({
      exportedAt: "2026-07-21T12:00:00.000Z",
      date: "2026-07-21",
      daySnapshot: day,
    }),
    review: buildReview19ExportPayload({
      records: [review],
      exportedAt: "2026-07-22T12:00:00.000Z",
    }),
    all: buildAllDataExportPayload({
      dailyData: [day],
      review19Data: [duplicate, review],
      exportedAt: "2026-07-22T12:00:00.000Z",
      versionInfo: {
        dataSchemaVersion: 3,
        appVersion: "fixture-app",
        buildId: "fixture-build",
      },
    }),
  };
  const json = JSON.stringify(bundle, (key, value) =>
    key === "appVersion"
      ? "<appVersion>"
      : key === "buildId"
        ? "<buildId>"
        : value
  );

  // Pin each added field/copy, then keep the pre-extension golden for every
  // other byte. The new businessMonth metadata adds exactly four July fields.
  assert.equal(bundle.automatic.daySnapshot.businessMonth, 7);
  assert.equal(bundle.review.records[0].businessMonth, 7);
  assert.equal(bundle.all.dailyData[0].businessMonth, 7);
  assert.equal(bundle.all.review19Data[0].businessMonth, 7);
  let newPolicyCopies = 0;
  let expectedRouteCopies = 0;
  let businessMonthCopies = 0;
  let nightStaffFlagCopies = 0;
  let review19AnalysisRulesCopies = 0;
  const signedRateFields = {
    calculationOrder: "global_before_lower_limit_v1",
    normalRateBeforeGlobalAdjustmentPercent: 35,
    manyRateBeforeGlobalAdjustmentPercent: 45,
  } as const;
  const signedRateCopies = new Map<string, number>();
  assert.equal(rate.normalRateBeforeLimitsPercent, 35);
  assert.equal(rate.manyRateBeforeLimitsPercent, 45);
  assert.equal(rate.displayedNormalRatePercent, 35);
  assert.equal(rate.displayedManyRatePercent, 45);
  const legacyJson = JSON.stringify(JSON.parse(json), (key, value) => {
    if (key === "review19AnalysisRules") {
      assert.deepEqual(value, REVIEW19_ANALYSIS_RULES);
      review19AnalysisRulesCopies += 1;
      return undefined;
    }
    if (key === "nightStaffDiscountApplied") {
      assert.equal(value, false);
      nightStaffFlagCopies += 1;
      return undefined;
    }
    if (Object.prototype.hasOwnProperty.call(signedRateFields, key)) {
      assert.equal(value, signedRateFields[key as keyof typeof signedRateFields]);
      signedRateCopies.set(key, (signedRateCopies.get(key) ?? 0) + 1);
      return undefined;
    }
    if (key === "businessMonth") {
      assert.equal(value, 7);
      businessMonthCopies += 1;
      return undefined;
    }
    if (key === "expectedAreaIds") {
      assert.ok(Array.isArray(value));
      assert.equal(value.includes("autumn"), false);
      expectedRouteCopies += 1;
      return undefined;
    }
    if (key !== "slightlyUnpopular") return value;
    assert.deepEqual(value, {
      adjustmentPercent: 10,
      minimumActualCount: 10,
      splitPackTarget: "large_only",
    });
    newPolicyCopies += 1;
    return undefined;
  });
  assert.equal(newPolicyCopies, 2);
  assert.ok(expectedRouteCopies > 0);
  assert.equal(businessMonthCopies, 4);
  assert.equal(nightStaffFlagCopies, 2);
  assert.equal(review19AnalysisRulesCopies, 2);
  // Automatic and all-data exports each retain all three signed-order fields.
  // Only those explicitly verified additions are excluded from the old golden.
  for (const key of Object.keys(signedRateFields)) assert.equal(signedRateCopies.get(key), 2);
  assert.equal(legacyJson.length, 34742);
  assert.equal(
    createHash("sha256").update(legacyJson).digest("hex"),
    "f43b1708f17e37ba1d3ab32bd9bfa0786b67d7a36dc65db272a1c8f108d282a4",
  );
  assert.deepEqual(Object.keys(bundle.automatic), [
    "format",
    "version",
    "dataSchemaVersion",
    "appVersion",
    "buildId",
    "exportedAt",
    "date",
    "trigger",
    "dataQuality",
    "daySnapshot",
  ]);
  assert.deepEqual(Object.keys(bundle.review), [
    "format",
    "version",
    "dataSchemaVersion",
    "appVersion",
    "buildId",
    "exportedAt",
    "review19AnalysisRules",
    "count",
    "dataQuality",
    "records",
  ]);
  assert.deepEqual(Object.keys(bundle.all), [
    "exportType",
    "version",
    "dataSchemaVersion",
    "appVersion",
    "buildId",
    "exportedAt",
    "dailyData",
    "review19Data",
    "review19AnalysisRules",
    "dataQuality",
  ]);
}

assertPublicHookContract();
assertFacadeArchitectureGuards();
assertTimeBoundaries();
assertExportJsonCharacterization();

console.log("refactor characterization checks passed");
