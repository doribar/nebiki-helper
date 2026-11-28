import { getAreaRouteFromStoredIds, getAreaName, getAreaOrder, isAreaActiveForCurrentWork } from "./area.ts";
import type {
  AreaCountEvaluation,
  AreaId,
  AreaProgress,
  DailySessionSnapshot,
  PendingAreaCandidate,
  PendingReason,
  SessionData,
  SkipTargetOption,
} from "./types.ts";

function toPendingReason(progress: AreaProgress): PendingReason | null {
  if (progress.status === "skipped_manual") return "manual";
  if (progress.status === "postponed_few") return "few";
  return null;
}

function getDistance(fromAreaId: AreaId, toAreaId: AreaId): number {
  return Math.abs(getAreaOrder(fromAreaId) - getAreaOrder(toAreaId));
}

function sortByDistance(
  items: AreaProgress[],
  referenceAreaId: AreaId
): AreaProgress[] {
  return [...items].sort((a, b) => {
    const distanceDiff =
      getDistance(referenceAreaId, a.areaId) -
      getDistance(referenceAreaId, b.areaId);

    if (distanceDiff !== 0) return distanceDiff;

    return getAreaOrder(a.areaId) - getAreaOrder(b.areaId);
  });
}

function getLastDistinctDeferredBeforeCurrent(
  deferredAreaIds: AreaId[],
  referenceAreaId: AreaId
): AreaId | null {
  for (let i = deferredAreaIds.length - 1; i >= 0; i -= 1) {
    const areaId = deferredAreaIds[i];
    if (areaId !== referenceAreaId) return areaId;
  }

  return null;
}

function pickNextPendingByRouteDirection(params: {
  route: readonly AreaId[];
  items: AreaProgress[];
  referenceAreaId: AreaId;
  deferredAreaIds: AreaId[];
}): AreaProgress | null {
  const itemMap = new Map(params.items.map((item) => [item.areaId, item]));
  const referenceIndex = params.route.indexOf(params.referenceAreaId);
  if (referenceIndex === -1) return null;

  const previousAreaId = getLastDistinctDeferredBeforeCurrent(
    params.deferredAreaIds,
    params.referenceAreaId
  );
  const previousIndex = previousAreaId ? params.route.indexOf(previousAreaId) : -1;
  const direction = previousIndex === -1 || previousIndex === referenceIndex
    ? 1
    : referenceIndex > previousIndex
      ? 1
      : -1;

  const scan = (step: 1 | -1): AreaProgress | null => {
    for (
      let index = referenceIndex + step;
      index >= 0 && index < params.route.length;
      index += step
    ) {
      const areaId = params.route[index];
      const progress = itemMap.get(areaId);
      if (progress) return progress;
    }

    return null;
  };

  return scan(direction) ?? scan(direction === 1 ? -1 : 1);
}

function hasRouteDirectionHistory(
  deferredAreaIds: AreaId[],
  referenceAreaId: AreaId
): boolean {
  return getLastDistinctDeferredBeforeCurrent(deferredAreaIds, referenceAreaId) !== null;
}

function pickNextPending(params: {
  route: readonly AreaId[];
  items: AreaProgress[];
  referenceAreaId: AreaId;
  deferredAreaIds: AreaId[];
  allCandidatesAreDeferred: boolean;
  allRouteAreasArePending: boolean;
}): AreaProgress | null {
  const withoutCurrent =
    params.items.length > 1
      ? params.items.filter((progress) => progress.areaId !== params.referenceAreaId)
      : params.items;

  const candidates = withoutCurrent.length > 0 ? withoutCurrent : params.items;

  if (candidates.length > 1 && hasRouteDirectionHistory(params.deferredAreaIds, params.referenceAreaId)) {
    return pickNextPendingByRouteDirection({
      route: params.route,
      items: candidates,
      referenceAreaId: params.referenceAreaId,
      deferredAreaIds: params.deferredAreaIds,
    }) ?? sortByDistance(candidates, params.referenceAreaId)[0] ?? null;
  }

  if ((params.allCandidatesAreDeferred || params.allRouteAreasArePending) && candidates.length > 1) {
    return pickNextPendingByRouteDirection({
      route: params.route,
      items: candidates,
      referenceAreaId: params.referenceAreaId,
      deferredAreaIds: params.deferredAreaIds,
    }) ?? sortByDistance(candidates, params.referenceAreaId)[0] ?? null;
  }

  return sortByDistance(candidates, params.referenceAreaId)[0] ?? null;
}

export function getNextPendingCandidate(params: {
  areaProgressMap: Record<AreaId, AreaProgress>;
  referenceAreaId: AreaId;
  deferredAreaIds?: AreaId[];
  excludeDeferred?: boolean;
  preferredReason?: PendingReason | null;
  normalFlowOrder?: readonly AreaId[];
}): PendingAreaCandidate | null {
  const route = params.normalFlowOrder ?? getAreaRouteFromStoredIds(undefined, Object.keys(params.areaProgressMap));
  const deferredSet = new Set(params.deferredAreaIds ?? []);
  const allPendingWithCurrent = Object.values(params.areaProgressMap).filter((p) => {
    return isAreaActiveForCurrentWork(p.areaId) &&
      (p.status === "skipped_manual" || p.status === "postponed_few");
  });
  // Exclusion is for automatic traversal only. Pending status and explicit
  // target selection do not depend on which areas were deferred this round.
  const allPending = allPendingWithCurrent.filter(
    (progress) => progress.areaId !== params.referenceAreaId &&
      (!params.excludeDeferred || !deferredSet.has(progress.areaId))
  );

  if (allPending.length === 0) return null;

  const manualAll = allPending.filter((p) => p.status === "skipped_manual");
  const fewAll = allPending.filter((p) => p.status === "postponed_few");
  const manualNonDeferred = manualAll.filter((p) => !deferredSet.has(p.areaId));
  const fewNonDeferred = fewAll.filter((p) => !deferredSet.has(p.areaId));

  const allCandidatesAreDeferred = manualAll.length > 0
    ? manualNonDeferred.length === 0
    : fewNonDeferred.length === 0;
  const prioritized =
    manualAll.length > 0
      ? manualNonDeferred.length > 0
        ? manualNonDeferred
        : manualAll
      : fewNonDeferred.length > 0
        ? fewNonDeferred
        : fewAll;

  const picked = pickNextPending({
    route,
    items: prioritized,
    referenceAreaId: params.referenceAreaId,
    deferredAreaIds: params.deferredAreaIds ?? [],
    allCandidatesAreDeferred,
    allRouteAreasArePending:
      allPendingWithCurrent.filter((progress) => progress.status === "skipped_manual").length ===
      route.length,
  });
  if (!picked) return null;

  const reason = toPendingReason(picked);
  if (!reason) return null;

  return {
    areaId: picked.areaId,
    areaName: getAreaName(picked.areaId),
    reason,
  };
}

export function getAdoptedEvaluation(progress: AreaProgress): AreaCountEvaluation | undefined {
  // These are saved adopted results. Do not re-resolve a human intermediate
  // selection using the return time, or fall back to the raw automatic result.
  return progress.areaCountEvaluation ??
    progress.humanEvaluationDetails?.resolvedEvaluation ??
    progress.areaCountDecisionBasis?.finalEvaluation;
}

/** The caller invokes this only after another area's discount work is complete. */
export function getNextPriorityPendingCandidate(params: {
  areaProgressMap: Record<AreaId, AreaProgress>;
  referenceAreaId: AreaId;
  normalFlowOrder?: readonly AreaId[];
  session?: Pick<SessionData, "date" | "discountTime"> | null;
  /** Canonical archive/current-journal view, read afresh by the completion handler. */
  previousSessionSnapshots?: readonly DailySessionSnapshot[];
}): PendingAreaCandidate | null {
  const activeRoute = new Set(params.normalFlowOrder ??
    getAreaRouteFromStoredIds(undefined, Object.keys(params.areaProgressMap)));
  const session = params.session;
  // Select the saved operation before inspecting its evaluation. A later
  // correction without a many-side result must not revive an older result.
  const previousSession = session?.discountTime === "17"
    ? params.previousSessionSnapshots?.filter((snapshot) =>
        snapshot.session.date === session.date &&
        snapshot.session.discountTime === "15" &&
        (snapshot.screen === "done" || snapshot.sessionEndReason === "auto_time_transition"),
      ).toSorted((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0]
    : undefined;
  const candidates = Object.values(params.areaProgressMap).filter((progress) => {
    if (!isAreaActiveForCurrentWork(progress.areaId) ||
      !activeRoute.has(progress.areaId) ||
      progress.areaId === params.referenceAreaId ||
      progress.status !== "skipped_manual") return false;
    const previousProgress = previousSession?.areas?.[progress.areaId];
    const evaluation = getAdoptedEvaluation(progress) ??
      (previousProgress?.areaId === progress.areaId
        ? getAdoptedEvaluation(previousProgress) : undefined);
    return evaluation === "many" || evaluation === "slightly_many";
  });
  const picked = sortByDistance(candidates, params.referenceAreaId)[0];
  return picked ? {
    areaId: picked.areaId,
    areaName: getAreaName(picked.areaId),
    reason: "manual",
  } : null;
}


export function getPendingResumeScreen(progress: AreaProgress): "area_judge" | "rate_display" {
  if (progress.areaJudge) {
    return "rate_display";
  }

  return "area_judge";
}

export function getPendingRemainingCount(
  areaProgressMap: Record<AreaId, AreaProgress>
): number {
  return Object.values(areaProgressMap).filter(
    (p) => isAreaActiveForCurrentWork(p.areaId) &&
      (p.status === "skipped_manual" || p.status === "postponed_few")
  ).length;
}

export function getSkipTargetOptions(params: {
  areaProgressMap: Record<AreaId, AreaProgress>;
  currentAreaId: AreaId;
}): SkipTargetOption[] {
  return Object.values(params.areaProgressMap)
    .filter(
      (progress) =>
        isAreaActiveForCurrentWork(progress.areaId) &&
        progress.areaId !== params.currentAreaId &&
        progress.status !== "completed" &&
        progress.status !== "auto_skipped_late_time"
    )
    .sort((a, b) => {
      return getDistance(params.currentAreaId, a.areaId) - getDistance(params.currentAreaId, b.areaId);
    })
    .map((progress) => ({
      areaId: progress.areaId,
      areaName: getAreaName(progress.areaId),
      resumeScreen: getPendingResumeScreen(progress),
      status: progress.status,
    }));
}

export type CurrentAreaSkipDecision =
  | {
      canSkip: true;
      reason: "alternative_available";
      alternatives: SkipTargetOption[];
    }
  | {
      canSkip: false;
      reason: "no_alternative_area";
      alternatives: [];
    };

/**
 * 「今はスキップ」が完了扱いにならないための事前判定。
 *
 * 現在エリア以外に未完了の移動先がある場合だけスキップを許可する。
 * stateを変更しないpure decisionなので、呼び出し側はcanSkip=falseなら
 * 現在画面に留まり、通知だけを表示できる。
 */
export function getCurrentAreaSkipDecision(params: {
  areaProgressMap: Record<AreaId, AreaProgress>;
  currentAreaId: AreaId;
}): CurrentAreaSkipDecision {
  const alternatives = getSkipTargetOptions(params);

  if (alternatives.length === 0) {
    return {
      canSkip: false,
      reason: "no_alternative_area",
      alternatives: [],
    };
  }

  return {
    canSkip: true,
    reason: "alternative_available",
    alternatives,
  };
}
