import type {
  AppState,
  AreaId,
  AreaProgress,
  DailySessionSnapshot,
  DemandCycle,
  DoneSummaryItem,
  Review19DayCheckSnapshot,
  Review19Reference,
  Review19Result,
  Review19Snapshot,
  SessionData,
  SessionDraft,
  TemperatureComfortAnalysis,
  WeatherInput,
} from "../../domain/types";
import type {
  AreaCountDecisionBasis,
  AreaCountRecord,
} from "../../domain/areaCountHistory.ts";
import { getAreaName, getAreaRouteFromStoredIds, getOperationalAreaRoute, getExpectedAreaIdsForStoredRecord, getAreaIdsIncludingStoredAnalysis, isAreaActiveForCurrentWork, normalizeAreaIds } from "../../domain/area";
import { getBasisGuideDisplay, getWeekdayBaseInfo } from "../../domain/weekdayBase";
import { getFinalTimeGuide, getFinalTimeInstructionSteps } from "../../domain/discount";
import { loadReview19Records } from "../../domain/storage";
import { cloneHourlyForecasts, resolveWeatherInputForDiscount } from "../../domain/hourlyWeather.ts";
import { parseReview19RatePercent } from "../../domain/review19.ts";
import {
  cloneAreaCountRecords,
  evaluationText as getAreaCountEvaluationText,
} from "../../domain/areaCountHistory.ts";
import { getCurrentDataVersionInfo } from "../../domain/dataVersion.ts";
import { normalizeDemandCycle } from "../../domain/demandCycle.ts";
import { supportsObonCalendarRule } from "../../domain/obon.ts";
import { getAreaJudgeText } from "./ratePresentation.ts";
import {
  buildAnalysisWeatherContext,
  buildDayAnalysisCalendarContext,
  buildProductionAnalysis,
  mergeProductionAnalyses,
  buildSessionAnalysisCalendarContext,
  chooseBestAnalysisWeatherContext,
  hasCapturedNextHolidayReference,
  normalizeAnalysisCalendarContext,
} from "../../domain/analysisMetadata.ts";
import { normalizeGlobalDiscountAdjustmentPercent } from "../../domain/globalDiscountAdjustment.ts";
import { isBusinessMonth, monthFromBusinessDate } from "../../domain/businessMonth.ts";

function getAreaCountRecordDemandCycle(record: AreaCountRecord): DemandCycle {
  return normalizeDemandCycle(
    (record as AreaCountRecord & { demandCycle?: unknown }).demandCycle,
  );
}

function cloneDailySessionSnapshotWithDemandCycle(
  snapshot: DailySessionSnapshot,
  fallbackDemandCycle?: DemandCycle,
): DailySessionSnapshot {
  const cloned = JSON.parse(JSON.stringify(snapshot)) as DailySessionSnapshot;
  const demandCycle = normalizeDemandCycle(
    cloned.demandCycle ?? cloned.session?.demandCycle ?? fallbackDemandCycle,
  );
  for (const areaId of Object.keys(cloned.areas) as AreaId[]) {
    const area = cloned.areas[areaId];
    const rateDecisionSnapshot = area?.rateDecisionSnapshot;
    if (rateDecisionSnapshot) {
      rateDecisionSnapshot.demandCycle = demandCycle;
    }
    if (area?.areaCountDecisionBasis) {
      area.areaCountDecisionBasis.demandCycle = demandCycle;
    }
  }
  return {
    ...cloned,
    demandCycle,
    session: {
      ...cloned.session,
      demandCycle,
    },
  };
}

/** A disabled placeholder is not a new observation or an unfinished work item. */
function hasSavedAreaObservation(progress: AreaProgress | undefined): boolean {
  return Boolean(progress && (
    typeof progress.areaCount === "number" ||
    progress.areaJudge != null ||
    progress.areaCountEvaluation ||
    progress.humanEvaluationDetails ||
    progress.rateDecisionSnapshot ||
    progress.completedAt ||
    progress.status === "completed"
  ));
}

function isNextHolidayReferenceUsedInSnapshot(
  areaDecisionBases: readonly { basis?: AreaCountDecisionBasis }[],
): boolean {
  // A resumed session with only legacy comparisons keeps its original guidance.
  // A fresh or mixed session uses today's guidance and preserves each area's basis.
  return !areaDecisionBases.some(({ basis }) => basis?.comparisonMode !== undefined) ||
    areaDecisionBases.some(({ basis }) => hasCapturedNextHolidayReference(basis));
}

function buildAreaSnapshotsFromState(params: {
  areaProgressMap: Record<AreaId, AreaProgress>;
  areaIds: readonly AreaId[];
  doneSummaryItems: DoneSummaryItem[];
  excludedAreaIds?: AreaId[];
  demandCycle: DemandCycle;
}): Record<AreaId, Review19Snapshot["areas"][AreaId]> {
  const doneSummaryByArea = params.doneSummaryItems.reduce((acc, item) => {
    acc[item.areaId] = item;
    return acc;
  }, {} as Record<AreaId, DoneSummaryItem>);
  const excludedAreaIdSet = new Set(params.excludedAreaIds ?? []);

  return [...params.areaIds].reverse().reduce((acc, areaId) => {
    const progress = params.areaProgressMap[areaId];
    const summary = doneSummaryByArea[areaId];
    const rateDecisionSnapshot = progress?.rateDecisionSnapshot
      ? {
          ...JSON.parse(JSON.stringify(progress.rateDecisionSnapshot)),
          demandCycle: params.demandCycle,
        }
      : undefined;
    const rateText =
      rateDecisionSnapshot?.displayedRateText ?? summary?.rateText ?? "未完了";
    const manyRateText = rateDecisionSnapshot
      ? `${rateDecisionSnapshot.displayedManyRatePercent}%`
      : summary?.manyRateText;
    const normalRateText = rateDecisionSnapshot?.displayedRateText ?? summary?.normalRateText;

    acc[areaId] = {
      ...getCurrentDataVersionInfo(),
      areaId,
      areaName: getAreaName(areaId),
      reviewExcluded: excludedAreaIdSet.has(areaId),
      reviewExcludeReason: excludedAreaIdSet.has(areaId) ? "few_at_15_and_17" : undefined,
      status: progress?.status ?? "unstarted",
      statusText: summary?.statusText,
      areaJudge: progress?.areaJudge ?? null,
      areaCount: progress?.areaCount,
      stapleItemCount: progress?.stapleItemCount,
      areaCountEvaluation: progress?.areaCountEvaluation,
      areaCountEvaluationSource: progress?.areaCountEvaluationSource,
      humanEvaluationDetails: progress?.humanEvaluationDetails
        ? JSON.parse(JSON.stringify(progress.humanEvaluationDetails))
        : undefined,
      areaCountDecisionBasis: progress?.areaCountDecisionBasis
        ? {
            ...JSON.parse(JSON.stringify(progress.areaCountDecisionBasis)),
            demandCycle: params.demandCycle,
          } as AreaCountDecisionBasis
        : undefined,
      areaRateAdjustment: progress?.areaRateAdjustment,
      judgeText: summary?.judgeText ?? getAreaJudgeText(progress?.areaJudge ?? null),
      rateText,
      ratePercent:
        rateDecisionSnapshot?.displayedRatePercent ??
        parseReview19RatePercent(rateText),
      manyRateText,
      manyRatePercent:
        rateDecisionSnapshot?.displayedManyRatePercent ??
        parseReview19RatePercent(manyRateText),
      normalRateText,
      normalRatePercent:
        rateDecisionSnapshot?.displayedNormalRatePercent ??
        parseReview19RatePercent(normalRateText),
      visitedAt: progress?.visitedAt,
      completedAt: progress?.completedAt,
      skipReason: progress?.skipReason,
      rateDecisionSnapshot,
      rateDecisionSnapshotStatus: rateDecisionSnapshot
        ? "captured"
        : "legacy_not_captured",
      measurementStatus:
        typeof progress?.areaCount === "number"
          ? "measured"
          : progress?.measurementStatus,
      missingReason: progress?.missingReason,
      earlyDiscountResolution: progress?.earlyDiscountResolution,
      autoSkipKind: progress?.autoSkipKind,
      sourceDiscountTime: progress?.sourceDiscountTime,
      sourceSessionStartedAt: progress?.sourceSessionStartedAt,
      earlyDiscountCompletedAt: progress?.earlyDiscountCompletedAt,
      skipAcknowledgedAt: progress?.skipAcknowledgedAt,
      measurementRecordedAt: progress?.measurementRecordedAt,
      rateOrigin: progress?.rateOrigin,
    };

    return acc;
  }, {} as Review19Snapshot["areas"]);
}

export function createDailySessionSnapshot(params: {
  capturedAt: string;
  state: AppState;
  resolvedWeather: ReturnType<typeof resolveWeatherInputForDiscount>;
  weekdayBaseInfo: ReturnType<typeof getWeekdayBaseInfo>;
  basisGuide: ReturnType<typeof getBasisGuideDisplay>;
  lateTimeBonus: number;
  doneSummaryItems: DoneSummaryItem[];
  sessionEndReason?: DailySessionSnapshot["sessionEndReason"];
}): DailySessionSnapshot | null {
  const session = params.state.session;
  if (!session) return null;
  const demandCycle = normalizeDemandCycle(session.demandCycle);
  const storedAreaIds = params.state.normalFlowOrder ?? Object.keys(params.state.areaProgressMap);
  // A completed legacy source keeps its original denominator. In-progress work
  // uses the active route, while retained disabled observations remain evidence.
  const expectedAreaIds = params.state.screen === "done"
    ? getAreaRouteFromStoredIds(session.date, storedAreaIds)
    : getOperationalAreaRoute(session.date, storedAreaIds);
  const retainedDisabledIds = normalizeAreaIds(Object.keys(params.state.areaProgressMap))
    .filter((areaId) => !isAreaActiveForCurrentWork(areaId) && hasSavedAreaObservation(params.state.areaProgressMap[areaId]));
  const areaIds = getAreaRouteFromStoredIds(session.date, [...expectedAreaIds, ...retainedDisabledIds]);
  const areaDecisionBases = areaIds.map((areaId) => ({
    areaId,
    basis: params.state.areaProgressMap[areaId]?.areaCountDecisionBasis,
  }));
  const calendarContext = buildSessionAnalysisCalendarContext({
    date: session.date,
    weekday: session.weekday,
    discountTime: session.discountTime,
    sessionStartedAt: session.startedAt,
    manualWeekdayOverride: session.manualWeekdayOverride,
    applyObonRule: supportsObonCalendarRule(session.appVersion),
    applyNextHolidayReferenceRule: isNextHolidayReferenceUsedInSnapshot(areaDecisionBases),
    areaDecisionBases,
  });

  return {
    version: 1,
    ...getCurrentDataVersionInfo(),
    expectedAreaIds,
    demandCycle,
    calendarContext,
    analysisWeatherContext: buildAnalysisWeatherContext(
      session.weather,
      session.discountTime,
    ),
    capturedAt: params.capturedAt,
    basisCapturedAt: params.capturedAt,
    sessionEndReason:
      params.sessionEndReason ??
      (params.state.screen === "done" ? "completed" : undefined),
    rateLogicVersion: "time_basic_rate_v1",
    screen: params.state.screen,
    session: {
      dataSchemaVersion: session.dataSchemaVersion,
      appVersion: session.appVersion,
      buildId: session.buildId,
      globalDiscountAdjustmentPercent:
        normalizeGlobalDiscountAdjustmentPercent(
          session.globalDiscountAdjustmentPercent,
        ),
      date: session.date,
      weekday: session.weekday,
      discountTime: session.discountTime,
      demandCycle,
      startedAt: session.startedAt,
      manualWeekdayOverride: session.manualWeekdayOverride,
      manualDiscountTimeOverride: session.manualDiscountTimeOverride,
      weather: JSON.parse(JSON.stringify(session.weather)),
      resolvedWeather: JSON.parse(JSON.stringify(params.resolvedWeather)),
    },
    basis: {
      rateLogicVersion: "time_basic_rate_v1",
      baseRateBonus: params.weekdayBaseInfo.baseRateBonus,
      ...(params.weekdayBaseInfo.eveningComfortRelief ? {
        eveningComfortRelief: JSON.parse(JSON.stringify(params.weekdayBaseInfo.eveningComfortRelief)),
      } : {}),
      lateTimeBonus: params.lateTimeBonus,
      totalRateBonus: params.weekdayBaseInfo.baseRateBonus + params.lateTimeBonus,
      baseRateBonusReason: [...params.weekdayBaseInfo.baseRateBonusReason],
      noticeText: params.basisGuide.noticeText,
      weekdaySummaryText: params.basisGuide.weekdaySummaryText,
      weekdayCalcText: params.basisGuide.weekdayCalcText,
      weekdayResultText: params.basisGuide.weekdayResultText,
      bonusSummaryText: params.basisGuide.bonusSummaryText,
      bonusCalcText: params.basisGuide.bonusCalcText,
      bonusResultText: params.basisGuide.bonusResultText,
    },
    areas: buildAreaSnapshotsFromState({
      areaIds,
      areaProgressMap: params.state.areaProgressMap,
      doneSummaryItems: params.doneSummaryItems,
      excludedAreaIds: params.state.review19ExcludedAreaIds,
      demandCycle,
    }),
    doneSummaryItems: JSON.parse(JSON.stringify(params.doneSummaryItems)) as DoneSummaryItem[],
    currentAreaId: params.state.currentAreaId,
    review19ExcludedAreaIds: [...params.state.review19ExcludedAreaIds],
  };
}

function getFinalGuideSummaryText(guide: ReturnType<typeof getFinalTimeGuide>): string {
  return getFinalTimeInstructionSteps(guide)
    .map((step) => `${step.subject}${step.rate}`)
    .join("・");
}

export function buildFinalSessionDoneSummaryItems(params: {
  session: SessionData;
  areaProgressMap: Record<AreaId, AreaProgress>;
  comfortScore: number;
}): DoneSummaryItem[] {
  return getAreaRouteFromStoredIds(params.session.date, Object.keys(params.areaProgressMap)).reverse().map((areaId) => {
    const progress = params.areaProgressMap[areaId];
    const guide = getFinalTimeGuide({
      weekday: params.session.weekday,
      weather21: params.session.weather.hourlyForecasts["21"].weather,
      temp21C: params.session.weather.hourlyForecasts["21"].tempC,
      comfortScore: params.comfortScore,
      areaCountEvaluation: progress?.areaCountEvaluation,
    });
    const rateText = getFinalGuideSummaryText(guide);

    return {
      areaId,
      areaName: getAreaName(areaId),
      judgeText: progress?.areaCountEvaluation
        ? getAreaCountEvaluationText(progress.areaCountEvaluation)
        : "履歴不足（残数補正なし）",
      rateText,
      normalRateText: rateText,
      statusText: typeof progress?.areaCount === "number" ? undefined : "残数未入力",
    };
  });
}

export function selectLatestReview19DayCheck(
  records: readonly Review19Result[],
  date: string,
  demandCycle?: DemandCycle,
): Review19DayCheckSnapshot | undefined {
  const targetDemandCycle = demandCycle === undefined
    ? undefined
    : normalizeDemandCycle(demandCycle);
  const latest = records
    .filter(
      (record) =>
        record.date === date &&
        Boolean(record.recordedAt) &&
        (targetDemandCycle === undefined ||
          normalizeDemandCycle(record.demandCycle) === targetDemandCycle),
    )
    .sort((a, b) => (a.recordedAt ?? "").localeCompare(b.recordedAt ?? ""))
    .at(-1);

  if (!latest?.recordedAt) return undefined;
  if (latest.daySnapshot?.review19Check) {
    const cloned = JSON.parse(
      JSON.stringify(latest.daySnapshot.review19Check),
    ) as Review19DayCheckSnapshot;
    return {
      ...cloned,
      demandCycle: normalizeDemandCycle(
        cloned.demandCycle ?? latest.daySnapshot.demandCycle ?? latest.demandCycle,
      ),
    };
  }

  return {
    version: 1,
    expectedAreaIds: latest.expectedAreaIds,
    ...(typeof latest.nightStaffDiscountApplied === "boolean"
      ? { nightStaffDiscountApplied: latest.nightStaffDiscountApplied }
      : {}),
    ...(isBusinessMonth(latest.businessMonth) ? { businessMonth: latest.businessMonth } : {}),
    dataSchemaVersion: latest.dataSchemaVersion,
    appVersion: latest.appVersion,
    buildId: latest.buildId,
    demandCycle: normalizeDemandCycle(latest.demandCycle),
    review19Status: latest.review19Status,
    recordedAt: latest.recordedAt,
    sessionStartedAt: latest.sessionStartedAt,
    reviewStartedAt: latest.reviewStartedAt,
    reviewCompletedAt: latest.reviewCompletedAt ?? latest.recordedAt,
    sourceUpdatedAt: latest.sourceUpdatedAt,
    areaCountRecordedAt: JSON.parse(JSON.stringify(latest.areaCountRecordedAt)) as Review19DayCheckSnapshot["areaCountRecordedAt"],
    ratingStatus: latest.ratingStatus,
    ratings: latest.ratings
      ? JSON.parse(JSON.stringify(latest.ratings)) as Review19DayCheckSnapshot["ratings"]
      : null,
    ratingScores: latest.ratingScores
      ? JSON.parse(JSON.stringify(latest.ratingScores)) as Review19DayCheckSnapshot["ratingScores"]
      : null,
    areaCounts: JSON.parse(JSON.stringify(latest.areaCounts)) as Review19DayCheckSnapshot["areaCounts"],
    areaEvaluations: latest.areaEvaluations
      ? JSON.parse(JSON.stringify(latest.areaEvaluations)) as Review19DayCheckSnapshot["areaEvaluations"]
      : undefined,
    excludedAreaIds: [...latest.excludedAreaIds],
    excludeReasons: JSON.parse(JSON.stringify(latest.excludeReasons)) as Review19DayCheckSnapshot["excludeReasons"],
    dataQuality: JSON.parse(JSON.stringify(latest.dataQuality)) as Review19DayCheckSnapshot["dataQuality"],
    calendarContext: latest.calendarContext
      ? JSON.parse(JSON.stringify(latest.calendarContext))
      : latest.reference?.calendarContext ?? latest.snapshot?.calendarContext,
    analysisWeatherContext: latest.analysisWeatherContext
      ? JSON.parse(JSON.stringify(latest.analysisWeatherContext))
      : latest.reference?.analysisWeatherContext ?? latest.snapshot?.analysisWeatherContext,
    productionAnalysis: latest.productionAnalysis
      ? JSON.parse(JSON.stringify(latest.productionAnalysis))
      : undefined,
    reference: latest.reference
      ? JSON.parse(JSON.stringify(latest.reference))
      : undefined,
    snapshot: latest.snapshot
      ? JSON.parse(JSON.stringify(latest.snapshot)) as Review19Snapshot
      : undefined,
  };
}

/**
 * 9-15以前のdomain test/legacy caller向け同期wrapper。
 * 9-16のproduction pathはselectLatestReview19DayCheckへarchive snapshotを渡し、
 * localStorage履歴へ暗黙依存しない。
 */
export function getLatestReview19DayCheck(
  date: string,
  demandCycle?: DemandCycle,
): Review19DayCheckSnapshot | undefined {
  return selectLatestReview19DayCheck(
    loadReview19Records(),
    date,
    demandCycle,
  );
}

export function createReview19DaySnapshot(params: {
  capturedAt: string;
  date: string;
  demandCycle?: DemandCycle;
  areaCountRecords: AreaCountRecord[];
  sessions: DailySessionSnapshot[];
  review19Check?: NonNullable<NonNullable<Review19Result["daySnapshot"]>["review19Check"]>;
}): NonNullable<Review19Result["daySnapshot"]> {
  const sameDateSession = params.sessions.find(
    (session) => session.session.date === params.date,
  );
  const sameDateAreaCountRecord = params.areaCountRecords.find(
    (record) => record.date === params.date,
  );
  const demandCycle = normalizeDemandCycle(
    params.demandCycle ??
      params.review19Check?.demandCycle ??
      sameDateSession?.demandCycle ??
      sameDateSession?.session.demandCycle ??
      (sameDateAreaCountRecord
        ? getAreaCountRecordDemandCycle(sameDateAreaCountRecord)
        : undefined),
  );
  const sessions = params.sessions
    .filter((session) =>
      session.session.date === params.date &&
      normalizeDemandCycle(
        session.demandCycle ?? session.session.demandCycle,
      ) === demandCycle &&
      (session.screen === "done" || session.sessionEndReason === "auto_time_transition")
    )
    .map((session) =>
      cloneDailySessionSnapshotWithDemandCycle(session, demandCycle),
    );
  const areaCountRecords = cloneAreaCountRecords(
    params.areaCountRecords.filter(
      (record) =>
        record.date === params.date &&
        getAreaCountRecordDemandCycle(record) === demandCycle,
    ),
  );
  const review19Check = params.review19Check &&
      normalizeDemandCycle(params.review19Check.demandCycle) === demandCycle
    ? {
        ...JSON.parse(JSON.stringify(params.review19Check)),
        demandCycle,
      } as NonNullable<NonNullable<Review19Result["daySnapshot"]>["review19Check"]>
    : undefined;
  const calendarContext = buildDayAnalysisCalendarContext({
    date: params.date,
    sessionContexts: [
      ...sessions.map((session) => session.calendarContext),
      review19Check?.snapshot?.calendarContext,
      review19Check?.reference?.calendarContext,
    ],
    areaRecordContexts: areaCountRecords.map((record) => record.calendarContext),
  });
  const analysisWeatherContext = chooseBestAnalysisWeatherContext([
    review19Check?.analysisWeatherContext,
    review19Check?.reference?.analysisWeatherContext,
    review19Check?.snapshot?.analysisWeatherContext,
    ...sessions.toReversed().map((session) => session.analysisWeatherContext),
  ]);
  const expectedAreaIds = getExpectedAreaIdsForStoredRecord(params.date, { sessions, review19Check, areaCountRecords });
  const rebuiltProductionAnalysis = buildProductionAnalysis({
    date: params.date,
    demandCycle,
    areaIds: expectedAreaIds,
    areaCountRecords,
    sessions,
    review19Check,
  });
  const productionAnalysis = mergeProductionAnalyses({
    persisted: review19Check?.productionAnalysis,
    rebuilt: rebuiltProductionAnalysis,
    areaIds: getAreaIdsIncludingStoredAnalysis(expectedAreaIds, review19Check?.productionAnalysis),
  })!;
  if (review19Check) {
    review19Check.calendarContext =
      normalizeAnalysisCalendarContext(review19Check.calendarContext) ??
      normalizeAnalysisCalendarContext(review19Check.reference?.calendarContext) ??
      normalizeAnalysisCalendarContext(review19Check.snapshot?.calendarContext);
    review19Check.analysisWeatherContext = analysisWeatherContext;
    review19Check.productionAnalysis = productionAnalysis;
  }

  return {
    version: 1,
    ...getCurrentDataVersionInfo(),
    capturedAt: params.capturedAt,
    expectedAreaIds,
    date: params.date,
    businessMonth: monthFromBusinessDate(params.date),
    demandCycle,
    calendarContext,
    analysisWeatherContext,
    productionAnalysis,
    rateLogicVersion: "time_basic_rate_v1",
    review19Status: params.review19Check?.review19Status ?? "not_performed",
    sessions,
    review19Check,
    areaCountRecords,
  };
}

export function createReview19Snapshot(params: {
  capturedAt: string;
  session: SessionData;
  resolvedWeather: ReturnType<typeof resolveWeatherInputForDiscount>;
  weekdayBaseInfo: ReturnType<typeof getWeekdayBaseInfo>;
  basisGuide: ReturnType<typeof getBasisGuideDisplay>;
  lateTimeBonus: number;
  reviewReference?: Review19Reference;
  excludedAreaIds: AreaId[];
  areaProgressMap: Record<AreaId, AreaProgress>;
  doneSummaryItems: DoneSummaryItem[];
}): Review19Snapshot {
  const demandCycle = normalizeDemandCycle(params.session.demandCycle);
  const areaIds = getAreaRouteFromStoredIds(params.session.date, Object.keys(params.areaProgressMap))
    .filter((areaId) => isAreaActiveForCurrentWork(areaId) || hasSavedAreaObservation(params.areaProgressMap[areaId]));
  const areas = buildAreaSnapshotsFromState({
    areaIds,
    areaProgressMap: params.areaProgressMap,
    doneSummaryItems: params.doneSummaryItems,
    excludedAreaIds: params.excludedAreaIds,
    demandCycle,
  });
  const areaDecisionBases = areaIds.map((areaId) => ({
    areaId,
    basis: params.areaProgressMap[areaId]?.areaCountDecisionBasis,
  }));
  const calendarContext = buildSessionAnalysisCalendarContext({
    date: params.session.date,
    weekday: params.session.weekday,
    discountTime: params.session.discountTime,
    sessionStartedAt: params.session.startedAt,
    manualWeekdayOverride: params.session.manualWeekdayOverride,
    applyObonRule: supportsObonCalendarRule(params.session.appVersion),
    applyNextHolidayReferenceRule: isNextHolidayReferenceUsedInSnapshot(areaDecisionBases),
    areaDecisionBases,
  });

  return {
    version: 1,
    ...getCurrentDataVersionInfo(),
    capturedAt: params.capturedAt,
    demandCycle,
    calendarContext,
    analysisWeatherContext: buildAnalysisWeatherContext(
      params.session.weather,
      params.session.discountTime,
    ),
    session: {
      dataSchemaVersion: params.session.dataSchemaVersion,
      appVersion: params.session.appVersion,
      buildId: params.session.buildId,
      globalDiscountAdjustmentPercent:
        normalizeGlobalDiscountAdjustmentPercent(
          params.session.globalDiscountAdjustmentPercent,
        ),
      date: params.session.date,
      weekday: params.session.weekday,
      discountTime: params.session.discountTime,
      demandCycle,
      startedAt: params.session.startedAt,
      manualWeekdayOverride: params.session.manualWeekdayOverride,
      manualDiscountTimeOverride: params.session.manualDiscountTimeOverride,
      weather: JSON.parse(JSON.stringify(params.session.weather)),
      resolvedWeather: JSON.parse(JSON.stringify(params.resolvedWeather)),
    },
    basis: {
      rateLogicVersion: "time_basic_rate_v1",
      baseRateBonus: params.weekdayBaseInfo.baseRateBonus,
      ...(params.weekdayBaseInfo.eveningComfortRelief ? {
        eveningComfortRelief: JSON.parse(JSON.stringify(params.weekdayBaseInfo.eveningComfortRelief)),
      } : {}),
      lateTimeBonus: params.lateTimeBonus,
      totalRateBonus: params.weekdayBaseInfo.baseRateBonus + params.lateTimeBonus,
      baseRateBonusReason: [...params.weekdayBaseInfo.baseRateBonusReason],
      noticeText: params.basisGuide.noticeText,
      weekdaySummaryText: params.basisGuide.weekdaySummaryText,
      weekdayCalcText: params.basisGuide.weekdayCalcText,
      weekdayResultText: params.basisGuide.weekdayResultText,
      bonusSummaryText: params.basisGuide.bonusSummaryText,
      bonusCalcText: params.basisGuide.bonusCalcText,
      bonusResultText: params.basisGuide.bonusResultText,
    },
    areas,
    reviewReference: params.reviewReference
      ? {
          ...JSON.parse(JSON.stringify(params.reviewReference)),
          demandCycle,
        } as Review19Reference
      : undefined,
  };
}


export function createReview19Reference(
  draft: SessionDraft,
  temperatureComfortAnalysis?: TemperatureComfortAnalysis,
  applyObonRule = true,
): Review19Reference {
  const demandCycle = normalizeDemandCycle(draft.demandCycle);
  const reviewDraft: SessionDraft = {
    ...draft,
    discountTime: "19",
    manualDiscountTimeOverride: false,
    weather: {
      ...draft.weather,
      hourlyForecasts: cloneHourlyForecasts(draft.weather.hourlyForecasts),
    },
  };
  const resolvedWeather = {
    ...resolveWeatherInputForDiscount(reviewDraft.weather, "19"),
    ...(temperatureComfortAnalysis ? { temperatureComfortAnalysis } : {}),
  };
  const weekdayBaseInfo = getWeekdayBaseInfo(
    reviewDraft.weekday,
    "19",
    resolvedWeather,
    reviewDraft.date,
    demandCycle,
  );
  const basisGuide = getBasisGuideDisplay({
    date: reviewDraft.date,
    weekday: reviewDraft.weekday,
    discountTime: "19",
    demandCycle,
    weather: resolvedWeather,
    applyObonRule,
  });
  const calendarContext = buildSessionAnalysisCalendarContext({
    date: reviewDraft.date,
    weekday: reviewDraft.weekday,
    discountTime: "19",
    sessionStartedAt: null,
    manualWeekdayOverride: reviewDraft.manualWeekdayOverride,
    applyObonRule,
    areaDecisionBases: [],
  });

  return {
    date: reviewDraft.date,
    weekday: reviewDraft.weekday,
    discountTime: "19",
    demandCycle,
    calendarContext,
    analysisWeatherContext: buildAnalysisWeatherContext(reviewDraft.weather, "19"),
    weather: JSON.parse(JSON.stringify(reviewDraft.weather)) as WeatherInput,
    resolvedWeather: JSON.parse(JSON.stringify(resolvedWeather)),
    basis: {
      rateLogicVersion: "time_basic_rate_v1",
      baseRateBonus: weekdayBaseInfo.baseRateBonus,
      baseRateBonusReason: [...weekdayBaseInfo.baseRateBonusReason],
      noticeText: basisGuide.noticeText,
      weekdaySummaryText: basisGuide.weekdaySummaryText,
      weekdayCalcText: basisGuide.weekdayCalcText,
      weekdayResultText: basisGuide.weekdayResultText,
      bonusSummaryText: basisGuide.bonusSummaryText,
      bonusCalcText: basisGuide.bonusCalcText,
      bonusResultText: basisGuide.bonusResultText,
    },
  };
}

export function createReview19WeatherDraft(session: SessionData): SessionDraft {
  return {
    date: session.date,
    weekday: session.weekday,
    discountTime: "19",
    demandCycle: normalizeDemandCycle(session.demandCycle),
    manualWeekdayOverride: session.manualWeekdayOverride,
    manualDiscountTimeOverride: false,
    weather: {
      ...session.weather,
      hourlyForecasts: cloneHourlyForecasts(session.weather.hourlyForecasts),
    },
  };
}
