import type {
  AppState,
  DailySessionSnapshot,
  LastSessionWeatherRecord,
  Review19Result,
} from "../../domain/types";
import { normalizeDemandCycle } from "../../domain/demandCycle.ts";
import { getOperationalAreaRoute, isAreaActiveForCurrentWork } from "../../domain/area.ts";
import { supportsObonCalendarRule } from "../../domain/obon.ts";
import { createInitialReview19Result } from "../../domain/review19.ts";
import { canStartReview19FromCurrentState, formatLocalDate } from "./clock.ts";
import { createReview19Reference, createReview19WeatherDraft } from "./sessionSnapshots.ts";
import { normalizeLoadedState } from "./stateNormalization.ts";
import { resolveSessionTemperatureComfort } from "./temperatureComfortState.ts";
import { retireManualWeekdayDraft } from "./operationalWeekday.ts";

/** 実際に開始した18:30sessionだけを夜値引日の証拠にする。入力draftだけでは判定しない。 */
export function hasStarted1830Session(params: {
  state: AppState;
  now: Date;
  snapshots?: readonly DailySessionSnapshot[];
}): boolean {
  const date = formatLocalDate(params.now);
  const isNightSession = (session: AppState["session"]) =>
    session?.date === date && session.discountTime === "18" && Boolean(session.startedAt);
  return isNightSession(params.state.session) ||
    Boolean(params.snapshots?.some((snapshot) => isNightSession(snapshot.session)));
}

/** 通常日は当日17時sourceから18:55以降Review19へ直接進む。時刻の上限は設けない。 */
export function getAutomaticReview19TransitionKey(params: {
  state: AppState;
  now: Date;
  records?: Review19Result[];
  isTestMode?: boolean;
  /** 旧呼出互換。入力draftへの遷移だけでは、実施済み夜sessionの証拠にしない。 */
  hasTransitionedTo1830?: boolean;
  snapshots?: readonly DailySessionSnapshot[];
}): string | null {
  const { state, now } = params;
  const currentDate = formatLocalDate(now);
  if (
    params.isTestMode ||
    hasStarted1830Session(params) ||
    state.screen === "start" ||
    state.screen === "review19_weather" ||
    state.screen === "review19" ||
    state.screen === "review19_done" ||
    state.session?.date !== currentDate ||
    state.session.discountTime !== "17" ||
    now.getHours() * 60 + now.getMinutes() < 18 * 60 + 55 ||
    state.review19?.date === currentDate ||
    !canStartReview19FromCurrentState(params)
  ) {
    return null;
  }
  return [currentDate, state.session.startedAt, "17", "review19"].join("|");
}

/** 手動開始と通常の自動遷移が共用する、17時sourceからのReview19生成。保存・通知は呼出側。 */
export function createReview19StartState(params: {
  currentState: AppState;
  sourceState: AppState;
  now: Date;
  snapshots: DailySessionSnapshot[];
  lastSessionWeather: LastSessionWeatherRecord | null;
  fixedTime?: boolean;
}): AppState {
  const { currentState, sourceState, now } = params;
  const session = sourceState.session;
  if (!session) return currentState;
  // New observation uses the business date; the saved source remains evidence.
  const reviewDraft = retireManualWeekdayDraft(createReview19WeatherDraft(session), {
    fixedTime: params.fixedTime,
  });
  const initialReview19 = createInitialReview19Result({
    date: session.date,
    demandCycle: normalizeDemandCycle(session.demandCycle),
    sessionStartedAt: session.startedAt,
    reviewStartedAt: now.toISOString(),
    excludedAreaIds: sourceState.review19ExcludedAreaIds.filter(isAreaActiveForCurrentWork),
    expectedAreaIds: getOperationalAreaRoute(session.date, sourceState.normalFlowOrder ?? Object.keys(sourceState.areaProgressMap)),
  });
  const unfinishedReview19 = [currentState.review19, sourceState.review19].find((review) =>
    review?.date === session.date &&
    review.sessionStartedAt === session.startedAt &&
    !review.recordedAt,
  );
  const reviewTemperatureComfort = resolveSessionTemperatureComfort({
    date: reviewDraft.date,
    discountTime: "19",
    weather: reviewDraft.weather,
    snapshots: params.snapshots,
    lastSessionWeather: params.lastSessionWeather,
    previousSession: session,
  }).analysis;

  return {
    ...currentState,
    session,
    screen: "review19",
    sessionDraft: reviewDraft,
    areaProgressMap: sourceState.areaProgressMap,
    normalFlowOrder: sourceState.normalFlowOrder,
    review19ExcludedAreaIds: sourceState.review19ExcludedAreaIds,
    currentAreaId: null,
    currentFlow: "normal",
    priorityReturnContext: undefined,
    pendingDeferredAreaIds: [],
    timeSwitchNotice: null,
    review19: {
      ...(unfinishedReview19 ?? initialReview19),
      nightStaffDiscountApplied: unfinishedReview19?.nightStaffDiscountApplied === true,
      reference: unfinishedReview19?.reference ?? createReview19Reference(
        reviewDraft,
        reviewTemperatureComfort,
        supportsObonCalendarRule(session.appVersion),
      ),
    },
  };
}

export function selectReview19SourceState(params: {
  currentState: AppState;
  savedSourceState: AppState | null;
  currentDate: string;
}): AppState | null {
  if (
    params.currentState.session?.date === params.currentDate &&
    params.currentState.session.discountTime === "17"
  ) {
    return params.currentState;
  }

  const savedSourceState = normalizeLoadedState(
    params.savedSourceState,
    params.currentState.sessionDraft,
  );

  return savedSourceState.session?.date === params.currentDate &&
    savedSourceState.session.discountTime === "17"
    ? savedSourceState
    : null;
}
