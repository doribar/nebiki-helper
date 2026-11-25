import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type {
  AreaId,
  AreaCountEvaluation,
  DemandCycle,
  DiscountTime,
  EditableAreaCountItem,
  FinalGuideData,
  GlobalDiscountAdjustmentPercent,
  HumanEvaluationDetails,
  HumanEvaluationAdjustment,
  HumanEvaluationSelection,
  RateDisplayData,
  SkipTargetOption,
} from "../../domain/types";
import { FULL_MODE_NOTICE_ITEMS } from "../../domain/fullMode";
import { ScreenHeader } from "../layout/ScreenHeader";
import { WeekdayBasePanel } from "../common/WeekdayBasePanel";
import { PrimaryButton } from "../layout/PrimaryButton";
import { JudgeHintDialog, ManualAreaJudgeHint } from "../common/JudgeHintDialog";
import {
  DayBeforeHolidayNotice,
  HolidayBeforeNormalWeekdayNotice,
  NextHolidayReferenceNotice,
  ThreeDayHolidayMiddleNotice,
} from "../common/DayBeforeHolidayNotice";
import { useSwipeToSkip } from "../../hooks/useSwipeToSkip";
import { getFinalTimeInstructionSteps } from "../../domain/discount";
import { AreaCountCorrectionPanel } from "../common/AreaCountCorrectionPanel.tsx";
import {
  evaluationText,
  getHolidayBeforeNormalWeekdayReferenceDetailLines,
  getNextHolidayWeekdayReferenceDetailLines,
  getThreeDayHolidayMiddleReferenceDetailLines,
  type AreaCountDecisionBasis,
} from "../../domain/areaCountHistory.ts";
import { getAreaCountBoundaryHint } from "../../domain/areaCountBoundaryHint.ts";
import { AreaCountStatusPanel } from "../common/AreaCountStatusPanel.tsx";
import type { AreaDecreaseDisplayContext } from "../../domain/areaDecreaseDisplay.ts";
import { getHumanEvaluationRangeLabel } from "../../domain/humanEvaluation.ts";
import { HumanEvaluationSelector } from "../common/HumanEvaluationSelector.tsx";
import type { MedianEvaluationDisplay } from "../../domain/medianEvaluationPresentation.ts";
import { formatGlobalDiscountAdjustment } from "../../domain/globalDiscountAdjustment.ts";
import { getAreaEvaluationLowerQuickAdjustmentDelayMs } from "../../domain/areaEvaluationAdjustment.ts";
import { getRuntimeNow } from "../../hooks/nebikiApp/clock.ts";

type RateDisplayScreenProps = {
  weekdayText: string;
  timeText: string;
  areaName: string;
  demandCycle?: DemandCycle;
  basisGuide: {
    noticeText?: string;
    nextHolidayReferenceNotice?: string;
    weekdaySummaryText?: string;
    weekdayDetailLines?: string[];
    bonusSummaryText?: string;
    bonusDetailLines?: string[];
    referenceText: string;
    referenceConditionLabel: string;
  };
  pendingBanner?: {
    remainingCount: number;
    reason: "manual" | "few";
  } | null;
  timeSwitchNotice?: string | null;
  lateSkipNotice?: string | null;
  discountTime: DiscountTime;
  areaCount?: number | null;
  adoptedAreaEvaluation?: AreaCountEvaluation;
  areaCountDecisionBasis?: AreaCountDecisionBasis;
  decreaseDisplayContext?: AreaDecreaseDisplayContext | null;
  rateDisplay: RateDisplayData | null;
  rateDisplayBeforeGlobalAdjustment?: RateDisplayData | null;
  globalDiscountAdjustmentPercent?: GlobalDiscountAdjustmentPercent;
  medianEvaluationDisplay?: MedianEvaluationDisplay | null;
  humanEvaluationDetails?: HumanEvaluationDetails;
  canOverrideAreaCountEvaluation?: boolean;
  onOverrideAreaCountEvaluation?: (selection: HumanEvaluationSelection) => void;
  areaEvaluationQuickAdjustments?: HumanEvaluationAdjustment[];
  onApplyAreaEvaluationAdjustment?: (
    direction: HumanEvaluationAdjustment["direction"],
  ) => void;
  showDayBeforeHolidayNotice?: boolean;
  showThreeDayHolidayMiddleNotice?: boolean;
  showHolidayBeforeNormalWeekdayNotice?: boolean;
  finalGuide?: FinalGuideData;
  onNextArea: () => boolean | void;
  onRefreshRuntimeClock?: () => void;
  onSkip: () => void;
  onGoBack: () => void;
  onReturnHome: () => void;
  canChooseSkipTarget?: boolean;
  skipTargetOptions?: SkipTargetOption[];
  onChooseSkipTarget?: (areaId: SkipTargetOption["areaId"]) => void;
  editableAreaCounts?: EditableAreaCountItem[];
  onStartAreaCountCorrection?: (areaId: AreaId) => void;
};

const subActionButtonStyle: CSSProperties = {
  minWidth: 88,
  padding: "10px 14px",
  borderRadius: 12,
  border: "1px solid #ccc",
  background: "#fff",
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
};

type RateInstructionStep = {
  key: string;
  title: ReactNode;
  rateLine: { main: string; note?: string };
  color?: string;
};

function shouldShowManyInstructionOnly(
  discountTime: DiscountTime,
  adoptedAreaEvaluation: AreaCountEvaluation | undefined,
  now: Date,
): boolean {
  return discountTime === "15" && adoptedAreaEvaluation !== "many" &&
    getAreaEvaluationLowerQuickAdjustmentDelayMs(discountTime, now) === 0;
}

function buildRateInstructionSteps(params: {
  rateDisplay: RateDisplayData | null;
  manyColor: string;
  normalColor: string;
}): RateInstructionStep[] {
  const {
    rateDisplay,
    manyColor,
    normalColor,
  } = params;
  if (!rateDisplay) return [];

  const steps: RateInstructionStep[] = [
    {
      key: "many",
      title: (
        <>
          多い商品を{rateDisplay.many.main}値引きしてください。
        </>
      ),
      rateLine: { main: rateDisplay.many.main },
      color: manyColor,
    },
    {
      key: "normal",
      title: (
        <>
          どちらでもない商品を
          <br />
          {rateDisplay.normal.main}値引きしてください。
        </>
      ),
      rateLine: rateDisplay.normal,
      color: normalColor,
    },
  ];
  return steps.filter((step) => step.rateLine.main.trim().length > 0);
}

function RateInstructionCard({
  step,
  currentIndex,
  totalCount,
  demandCycle,
  onDone,
}: {
  step: RateInstructionStep;
  currentIndex: number;
  totalCount: number;
  demandCycle: DemandCycle;
  onDone: () => void;
}) {
  const [showJudgeHint, setShowJudgeHint] = useState(false);

  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: totalCount > 1 ? "space-between" : "flex-end",
          gap: 12,
          marginBottom: 10,
        }}
      >
        {totalCount > 1 ? (
          <div
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: "#666",
            }}
          >
            {currentIndex + 1} / {totalCount}
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => setShowJudgeHint(true)}
          style={{
            border: 0,
            background: "transparent",
            color: "#555",
            fontSize: 14,
            fontWeight: 700,
            textDecoration: "underline",
            textUnderlineOffset: 3,
            cursor: "pointer",
            padding: "4px 0",
            whiteSpace: "nowrap",
          }}
        >
          迷ったら…
        </button>
      </div>

      <div
        style={{
          fontSize: 18,
          fontWeight: 700,
          lineHeight: 1.7,
          color: step.color,
        }}
      >
        {step.title}
      </div>

      {step.rateLine.note ? (
        <div
          style={{
            marginTop: 12,
            fontSize: 14,
            lineHeight: 1.7,
            whiteSpace: "pre-wrap",
            color: step.color,
          }}
        >
          {step.rateLine.note}
        </div>
      ) : null}

      <div style={{ marginTop: 24 }}>
        <PrimaryButton onClick={onDone}>終わった</PrimaryButton>
      </div>

      {showJudgeHint ? (
        <JudgeHintDialog
          purpose="product"
          demandCycle={demandCycle}
          onClose={() => setShowJudgeHint(false)}
        />
      ) : null}
    </>
  );
}

export function NoticeItems() {
  return (
    <div style={{ lineHeight: 1.8 }}>
      {FULL_MODE_NOTICE_ITEMS.map((segments, itemIndex) => (
        <div key={itemIndex}>
          ・
          {segments.map((segment, segmentIndex) =>
            segment.emphasis ? (
              <strong key={segmentIndex}>{segment.text}</strong>
            ) : (
              <span key={segmentIndex}>{segment.text}</span>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

function NoticeSection() {
  return (
    <section
      style={{
        border: "1px solid #ddd",
        borderRadius: 12,
        padding: 16,
        marginBottom: 16,
        background: "#fff",
      }}
    >
      <div style={{ fontWeight: 800, marginBottom: 8 }}>注意事項</div>
      <NoticeItems />
    </section>
  );
}

export function RateDisplayScreen({
  weekdayText,
  timeText,
  areaName,
  demandCycle = "normal",
  basisGuide,
  timeSwitchNotice,
  lateSkipNotice,
  discountTime,
  areaCount,
  adoptedAreaEvaluation,
  areaCountDecisionBasis,
  decreaseDisplayContext,
  rateDisplay,
  rateDisplayBeforeGlobalAdjustment = null,
  globalDiscountAdjustmentPercent = 0,
  medianEvaluationDisplay = null,
  humanEvaluationDetails,
  canOverrideAreaCountEvaluation = false,
  onOverrideAreaCountEvaluation,
  areaEvaluationQuickAdjustments = [],
  onApplyAreaEvaluationAdjustment,
  showDayBeforeHolidayNotice = false,
  showThreeDayHolidayMiddleNotice = false,
  showHolidayBeforeNormalWeekdayNotice = false,
  finalGuide,
  onNextArea,
  onRefreshRuntimeClock,
  onSkip,
  onGoBack,
  onReturnHome,
  canChooseSkipTarget = false,
  skipTargetOptions = [],
  onChooseSkipTarget,
  editableAreaCounts = [],
  onStartAreaCountCorrection,
}: RateDisplayScreenProps) {
  const isFinalTime = discountTime === "20";
  const { cancelSwipeGesture, ...swipeToSkipHandlers } = useSwipeToSkip({
    onSwipeLeft: onSkip,
  });
  const [showSkipTargetPicker, setShowSkipTargetPicker] = useState(false);
  const [showManualEvaluationOverride, setShowManualEvaluationOverride] = useState(false);
  const [rateInstructionStepIndex, setRateInstructionStepIndex] = useState(0);
  const rateInstructionActionRef = useRef({ stepIndex: 0, completing: false });
  const instructionNow = getRuntimeNow();
  const isLateInstructionBoundary =
    getAreaEvaluationLowerQuickAdjustmentDelayMs(discountTime, instructionNow) === 0;
  const showManyInstructionOnly = shouldShowManyInstructionOnly(
    discountTime, adoptedAreaEvaluation, instructionNow,
  );
  const manyColor = "#ff0000";
  const normalColor = "#008000";
  const productAmountReferenceText = basisGuide.referenceConditionLabel.replaceAll("・", " ");
  const nextHolidayHistoryLines = areaCountDecisionBasis?.nextHolidayWeekdayReference
    ? getNextHolidayWeekdayReferenceDetailLines(areaCountDecisionBasis.nextHolidayWeekdayReference)
    : null;
  const areaCountBoundaryHint = getAreaCountBoundaryHint({
    discountTime,
    areaCount,
    areaCountDecisionBasis,
    adoptedEvaluation: adoptedAreaEvaluation,
  });
  const skipTargetGroups = [
    {
      label: "スキップしたエリア",
      options: skipTargetOptions.filter(
        (option) => option.status === "skipped_manual",
      ),
    },
    {
      label: "少ないため後回ししたエリア",
      options: skipTargetOptions.filter(
        (option) => option.status === "postponed_few",
      ),
    },
    {
      label: "未着手のエリア",
      options: skipTargetOptions.filter(
        (option) => option.status === "unstarted",
      ),
    },
  ].filter((group) => group.options.length > 0);

  const rateDisplaySignature = [
    rateDisplay?.many.main ?? "",
    rateDisplay?.many.note ?? "",
    rateDisplay?.normal.main ?? "",
    rateDisplay?.normal.note ?? "",
    rateDisplay?.few.main ?? "",
    rateDisplay?.few.note ?? "",
  ].join("|");
  // Manual decisions still restart instructions when their rate changes. Clock
  // updates keep the current step, including the removed late-15 normal step.
  const manualRateChangeSignature = JSON.stringify([
    globalDiscountAdjustmentPercent,
    adoptedAreaEvaluation,
    areaCountDecisionBasis?.finalEvaluation,
    areaCountDecisionBasis?.areaRateAdjustment,
    humanEvaluationDetails,
  ]);
  const previousRateInstructionContextRef = useRef({
    areaName,
    canChooseSkipTarget,
    discountTime,
    rateDisplaySignature,
    manualRateChangeSignature,
    isLateInstructionBoundary,
  });

  useEffect(() => {
    const previous = previousRateInstructionContextRef.current;
    const screenChanged = previous.areaName !== areaName ||
      previous.canChooseSkipTarget !== canChooseSkipTarget ||
      previous.discountTime !== discountTime;
    const rateChanged = previous.rateDisplaySignature !== rateDisplaySignature;
    const manualRateChanged = previous.manualRateChangeSignature !== manualRateChangeSignature;
    const clockBoundaryChanged = previous.isLateInstructionBoundary !== isLateInstructionBoundary;
    previousRateInstructionContextRef.current = {
      areaName, canChooseSkipTarget, discountTime, rateDisplaySignature,
      manualRateChangeSignature, isLateInstructionBoundary,
    };
    // A new manual decision can supersede a queued completion even when rate
    // limits keep the text unchanged. Keep a removed normal step retryable.
    if (manualRateChanged) rateInstructionActionRef.current.completing = false;
    if (!screenChanged && !rateChanged) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShowSkipTargetPicker(false);
    setShowManualEvaluationOverride(false);
    // Late rates may arrive on the parent's next existing clock update after
    // a fresh click has already observed the deadline inside this screen.
    const preserveClockStep = !manualRateChanged &&
      (isLateInstructionBoundary || clockBoundaryChanged);
    const normalStepWasRemoved = showManyInstructionOnly && rateInstructionStepIndex > 0;
    if (screenChanged || (!preserveClockStep && !normalStepWasRemoved)) {
      rateInstructionActionRef.current = { stepIndex: 0, completing: false };
      setRateInstructionStepIndex(0);
    }
  }, [
    areaName,
    canChooseSkipTarget,
    discountTime,
    rateDisplaySignature,
    manualRateChangeSignature,
    isLateInstructionBoundary,
    showManyInstructionOnly,
    rateInstructionStepIndex,
  ]);
  const rateInstructionSteps = buildRateInstructionSteps({
    rateDisplay,
    manyColor,
    normalColor,
  });
  const selectedRateInstructionStepIndex = Math.min(
    rateInstructionStepIndex,
    Math.max(rateInstructionSteps.length - 1, 0),
  );
  const selectedRateInstructionStep = rateInstructionSteps[selectedRateInstructionStepIndex];
  const visibleRateInstructionSteps = rateInstructionSteps.filter(
    (step) => !showManyInstructionOnly || step.key !== "normal",
  );
  const showNeutralInstructionFinish = showManyInstructionOnly && (
    rateInstructionStepIndex > 0 || selectedRateInstructionStep?.key !== "many"
  );
  const currentRateInstructionStep = showNeutralInstructionFinish
    ? undefined : selectedRateInstructionStep;
  const finalInstructionSteps = finalGuide
    ? getFinalTimeInstructionSteps(finalGuide)
    : [];

  function handleRateInstructionDone() {
    const action = rateInstructionActionRef.current;
    if (action.completing || action.stepIndex !== rateInstructionStepIndex ||
      previousRateInstructionContextRef.current.manualRateChangeSignature !== manualRateChangeSignature) return;
    const showManyOnlyAtClick = shouldShowManyInstructionOnly(
      discountTime, adoptedAreaEvaluation, getRuntimeNow(),
    );
    if (!showManyOnlyAtClick && rateInstructionStepIndex < rateInstructionSteps.length - 1) {
      action.stepIndex = rateInstructionStepIndex + 1;
      setRateInstructionStepIndex(action.stepIndex);
      // A local step render alone cannot refresh the parent's resolved rates.
      onRefreshRuntimeClock?.();
      return;
    }

    action.completing = true;
    try {
      // A refused completion remains available for an explicit retry.
      if (onNextArea() === false) action.completing = false;
    } catch (error) {
      action.completing = false;
      throw error;
    }
  }

  return (
    <main
      {...swipeToSkipHandlers}
      style={{ padding: 16, maxWidth: 480, margin: "0 auto" }}
    >
      <ScreenHeader
        weekdayText={weekdayText}
        timeText={timeText}
        areaName={areaName}
        rightAction={
          <button type="button" onClick={onGoBack} style={subActionButtonStyle}>
            戻る
          </button>
        }
      />

      <AreaCountStatusPanel
        areaCount={areaCount}
        decreaseAdjustment={areaCountDecisionBasis?.decreaseAdjustment}
        decreaseDisplayContext={decreaseDisplayContext}
      />

      {nextHolidayHistoryLines ? (
        <details
          aria-label="翌日休日の履歴基準"
          onTouchStart={(event) => {
            event.stopPropagation();
            cancelSwipeGesture();
          }}
          style={{
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            padding: "9px 11px",
            marginBottom: 12,
            background: "#f8fafc",
            color: "#334155",
            fontSize: 14,
            lineHeight: 1.6,
            overflowWrap: "anywhere",
          }}
        >
          <summary style={{ fontWeight: 800, cursor: "pointer" }}>翌日休日の履歴基準</summary>
          <div style={{ marginTop: 6 }}>
            {nextHolidayHistoryLines.map((line) => <div key={line}>{line}</div>)}
          </div>
        </details>
      ) : null}

      {areaCountDecisionBasis?.comparisonMode === "three_day_holiday_middle" &&
        areaCountDecisionBasis.threeDayHolidayMiddleReference ? (
        <details
          aria-label="三連休中日の履歴基準"
          onTouchStart={(event) => {
            event.stopPropagation();
            cancelSwipeGesture();
          }}
          style={{
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            padding: "9px 11px",
            marginBottom: 12,
            background: "#f8fafc",
            color: "#334155",
            fontSize: 14,
            lineHeight: 1.6,
            overflowWrap: "anywhere",
          }}
        >
          <summary style={{ fontWeight: 800, cursor: "pointer" }}>
            三連休中日の履歴基準
          </summary>
          <div style={{ marginTop: 6 }}>
            {getThreeDayHolidayMiddleReferenceDetailLines(
              areaCountDecisionBasis.threeDayHolidayMiddleReference,
              areaCountDecisionBasis.requiredSampleSize,
            ).map((line) => <div key={line}>{line}</div>)}
          </div>
        </details>
      ) : null}

      {areaCountDecisionBasis?.comparisonMode === "holiday_before_normal_weekday" &&
        areaCountDecisionBasis.holidayBeforeNormalWeekdayReference ? (
        <details
          aria-label="祝日翌日平日の履歴基準"
          onTouchStart={(event) => {
            event.stopPropagation();
            cancelSwipeGesture();
          }}
          style={{
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            padding: "9px 11px",
            marginBottom: 12,
            background: "#f8fafc",
            color: "#334155",
            fontSize: 14,
            lineHeight: 1.6,
            overflowWrap: "anywhere",
          }}
        >
          <summary style={{ fontWeight: 800, cursor: "pointer" }}>
            祝日翌日平日の履歴基準
          </summary>
          <div style={{ marginTop: 6 }}>
            {getHolidayBeforeNormalWeekdayReferenceDetailLines(
              areaCountDecisionBasis.holidayBeforeNormalWeekdayReference,
            ).map((line) => <div key={line}>{line}</div>)}
          </div>
        </details>
      ) : null}

      {timeSwitchNotice ? (
        <section
          style={{
            border: "1px solid #ead28b",
            borderRadius: 12,
            padding: 12,
            marginBottom: 16,
            background: "#fff8e1",
            whiteSpace: "pre-wrap",
            lineHeight: 1.7,
          }}
        >
          <div>{timeSwitchNotice}</div>
        </section>
      ) : null}

      {!isFinalTime && medianEvaluationDisplay ? (
        <section
          aria-label="履歴中央値による自動判定"
          style={{
            border: "1px solid #bfdbfe",
            borderRadius: 10,
            padding: "9px 11px",
            marginBottom: 12,
            background: "#eff6ff",
            color: "#1e3a8a",
            fontSize: 14,
            lineHeight: 1.6,
          }}
        >
          <div>
            中央値判定：<strong>{medianEvaluationDisplay.text}</strong>
          </div>
          {humanEvaluationDetails?.evaluationAdjustment?.applied ? (
            <div style={{ marginTop: 6 }}>
              人間補正：
              <strong>
                {humanEvaluationDetails.evaluationAdjustment.direction === "lower"
                  ? "1段少ない側"
                  : "1段多い側"}
              </strong>
              <br />
              採用判定：
              <strong>
                {evaluationText(
                  humanEvaluationDetails.evaluationAdjustment.finalEvaluation,
                )}
              </strong>
            </div>
          ) : null}
          {onApplyAreaEvaluationAdjustment
            ? areaEvaluationQuickAdjustments.map((adjustment) => (
                <button
                  key={adjustment.direction}
                  type="button"
                  aria-pressed={
                    humanEvaluationDetails?.evaluationAdjustment?.finalEvaluation ===
                    adjustment.finalEvaluation
                  }
                  onClick={() => onApplyAreaEvaluationAdjustment(adjustment.direction)}
                  style={{
                    width: "100%",
                    minHeight: 44,
                    marginTop: 8,
                    border: "1px solid #60a5fa",
                    borderRadius: 10,
                    background: "#fff",
                    color: "#1e3a8a",
                    fontSize: 14,
                    fontWeight: 900,
                    cursor: "pointer",
                  }}
                >
                  {evaluationText(adjustment.finalEvaluation)}にする
                </button>
              ))
            : null}
        </section>
      ) : null}

      {!isFinalTime && globalDiscountAdjustmentPercent !== 0 ? (
        <section
          aria-label="全体値引補正の適用内容"
          style={{
            border: "1px solid #fdba74",
            borderRadius: 10,
            padding: "9px 11px",
            marginBottom: 12,
            background: "#fff7ed",
            color: "#7c2d12",
            fontSize: 14,
            lineHeight: 1.6,
          }}
        >
          {rateDisplayBeforeGlobalAdjustment ? (
            <>
              {showManyInstructionOnly ? "多い商品の基準値引率：" : "基準値引率："}
              <strong>{showManyInstructionOnly
                ? rateDisplayBeforeGlobalAdjustment.many.main
                : rateDisplayBeforeGlobalAdjustment.normal.main}</strong>
              <br />
            </>
          ) : null}
          全体補正：
          <strong>
            {formatGlobalDiscountAdjustment(globalDiscountAdjustmentPercent)}
          </strong>
          {rateDisplay ? (
            <>
              <br />
              {showManyInstructionOnly ? "多い商品の補正後：" : "補正後："}
              <strong>{showManyInstructionOnly
                ? rateDisplay.many.main
                : rateDisplay.normal.main}</strong>
            </>
          ) : null}
        </section>
      ) : null}

      {humanEvaluationDetails &&
      humanEvaluationDetails.humanEvaluationScore9 % 2 === 0 &&
      humanEvaluationDetails.resolvedEvaluation ? (
        <section
          style={{
            border: "1px solid #c4b5fd",
            borderRadius: 10,
            padding: "9px 11px",
            marginBottom: 12,
            background: "#f5f3ff",
            color: "#4c1d95",
            fontSize: 13,
            fontWeight: 800,
            lineHeight: 1.6,
          }}
        >
          {getHumanEvaluationRangeLabel(humanEvaluationDetails, evaluationText)}
          <br />→ 判定確定時に「
          {evaluationText(humanEvaluationDetails.resolvedEvaluation)}」を採用して計算
        </section>
      ) : null}

      {!isFinalTime &&
      canOverrideAreaCountEvaluation &&
      onOverrideAreaCountEvaluation ? (
        <section
          style={{
            border: "1px solid #ddd",
            borderRadius: 10,
            padding: 10,
            marginBottom: 12,
            background: "#fafafa",
          }}
        >
          <button
            type="button"
            onClick={() =>
              setShowManualEvaluationOverride((current) => !current)
            }
            aria-expanded={showManualEvaluationOverride}
            style={{
              width: "100%",
              minHeight: 44,
              border: "1px solid #aaa",
              borderRadius: 10,
              background: "#fff",
              fontSize: 14,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            自動判定を手動で変更
          </button>
          {showManualEvaluationOverride ? (
            <div style={{ marginTop: 10 }}>
              <ManualAreaJudgeHint demandCycle={demandCycle} />
              <HumanEvaluationSelector
                ariaLabel={`自動判定の手動変更-${areaName}`}
                layout="stacked"
                showRateAdjustments
                onLongPressActivated={cancelSwipeGesture}
                onCommit={(selection) => {
                  setShowManualEvaluationOverride(false);
                  onOverrideAreaCountEvaluation(selection);
                }}
              />
            </div>
          ) : null}
        </section>
      ) : null}

      {!isFinalTime ? (
        <WeekdayBasePanel
          noticeText={basisGuide.noticeText}
          weekdaySummaryText={basisGuide.weekdaySummaryText}
          weekdayDetailLines={basisGuide.weekdayDetailLines}
          bonusSummaryText={basisGuide.bonusSummaryText}
          bonusDetailLines={basisGuide.bonusDetailLines}
        />
      ) : null}

      {lateSkipNotice ? (
        <section
          style={{
            border: "1px solid #ead28b",
            borderRadius: 12,
            padding: 12,
            marginBottom: 16,
            background: "#fff8e1",
            whiteSpace: "pre-wrap",
            lineHeight: 1.7,
            fontWeight: 700,
          }}
        >
          {lateSkipNotice}
        </section>
      ) : null}

      <section
        style={{
          border: "1px solid #ddd",
          borderRadius: 12,
          padding: 16,
          marginBottom: 16,
        }}
      >
        {!isFinalTime ? (
          <>
            <div
              aria-label="値引の基準とエリア判定"
              style={{ marginBottom: 14, lineHeight: 1.8, overflowWrap: "anywhere" }}
            >
              <div style={{ fontWeight: 800 }}>
                {productAmountReferenceText}{"　"}
                <span style={{ whiteSpace: "nowrap" }}>
                  エリア判定：{adoptedAreaEvaluation ? evaluationText(adoptedAreaEvaluation) : "未記録"}
                </span>
              </div>
              {areaCountBoundaryHint ? (
                <div
                  data-area-count-boundary-hint
                  style={{ color: "#475569", fontSize: 14, lineHeight: 1.5 }}
                >
                  {areaCountBoundaryHint}
                </div>
              ) : null}
              <div>を基準に考えて</div>
              {showManyInstructionOnly ? (
                <>
                  各商品の量が「
                  <span style={{ color: "#ff0000", fontWeight: 700 }}>多い</span>
                  」か確認してください。
                </>
              ) : (
                <>
                  <span>各商品の量が「</span>
                  <span style={{ color: "#ff0000", fontWeight: 700 }}>
                    多い
                  </span>
                  <span>・</span>
                  <span style={{ color: "#0000ff", fontWeight: 700 }}>
                    少ない
                  </span>
                  <span>・</span>
                  <span style={{ color: "#008000", fontWeight: 700 }}>
                    どちらでもない
                  </span>
                  <span>」のどれかを確認してください。</span>
                </>
              )}
            </div>

            {basisGuide.nextHolidayReferenceNotice ? (
              <NextHolidayReferenceNotice text={basisGuide.nextHolidayReferenceNotice} />
            ) : (
              <>
                <DayBeforeHolidayNotice visible={showDayBeforeHolidayNotice} />
                <ThreeDayHolidayMiddleNotice visible={showThreeDayHolidayMiddleNotice} />
                <HolidayBeforeNormalWeekdayNotice visible={showHolidayBeforeNormalWeekdayNotice} />
              </>
            )}

            {currentRateInstructionStep ? (
              <RateInstructionCard
                step={currentRateInstructionStep}
                currentIndex={visibleRateInstructionSteps.indexOf(currentRateInstructionStep)}
                totalCount={visibleRateInstructionSteps.length}
                demandCycle={demandCycle}
                onDone={handleRateInstructionDone}
              />
            ) : showNeutralInstructionFinish ? (
              <div>
                <div style={{ lineHeight: 1.8 }}>
                  このエリアの作業を終えたら、次のエリアへ進んでください。
                </div>
                <div style={{ marginTop: 24 }}>
                  <PrimaryButton onClick={handleRateInstructionDone}>終わった</PrimaryButton>
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div style={{ fontWeight: 800, marginBottom: 8 }}>
              20時30分は最終値引です
            </div>

            <DayBeforeHolidayNotice visible={showDayBeforeHolidayNotice} />
            <ThreeDayHolidayMiddleNotice
              visible={showThreeDayHolidayMiddleNotice}
            />
            <HolidayBeforeNormalWeekdayNotice
              visible={showHolidayBeforeNormalWeekdayNotice}
            />

            <div style={{ display: "grid", gap: 14, marginTop: 14 }}>
              {finalInstructionSteps.map((step) => (
                <div
                  key={`${step.subject}-${step.rate}`}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: "1px solid #ddd",
                    background: "#fafafa",
                    fontSize: 20,
                    fontWeight: 900,
                    lineHeight: 1.7,
                  }}
                >
                  {step.subject}
                  <br />
                  {step.rate}値引きしてください。
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
        {isFinalTime ? (
          <PrimaryButton onClick={onNextArea}>次のエリアへ</PrimaryButton>
        ) : null}

        <button type="button" onClick={onSkip} style={subActionButtonStyle}>
          今はスキップ（画面左スワイプ）
        </button>

        <button
          type="button"
          onClick={() => setShowSkipTargetPicker((current) => !current)}
          disabled={!(canChooseSkipTarget && skipTargetOptions.length > 0)}
          style={{
            ...subActionButtonStyle,
            background:
              canChooseSkipTarget && skipTargetOptions.length > 0
                ? "#fff"
                : "#eee",
            color:
              canChooseSkipTarget && skipTargetOptions.length > 0
                ? "#000"
                : "#999",
            cursor:
              canChooseSkipTarget && skipTargetOptions.length > 0
                ? "pointer"
                : "not-allowed",
          }}
        >
          スキップ先を選ぶ
        </button>

        {canChooseSkipTarget &&
        skipTargetOptions.length > 0 &&
        showSkipTargetPicker ? (
          <section
            style={{
              border: "1px solid #ddd",
              borderRadius: 12,
              padding: 12,
              background: "#fafafa",
            }}
          >
            <div style={{ display: "grid", gap: 12 }}>
              {skipTargetGroups.map((group) => (
                <div key={group.label}>
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>
                    {group.label}
                  </div>
                  <div style={{ display: "grid", gap: 8 }}>
                    {group.options.map((option) => (
                      <button
                        key={option.areaId}
                        type="button"
                        onClick={() => onChooseSkipTarget?.(option.areaId)}
                        style={{
                          ...subActionButtonStyle,
                          width: "100%",
                          textAlign: "left",
                        }}
                      >
                        {option.areaName}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      {!isFinalTime ? (
        <NoticeSection />
      ) : null}

      {onStartAreaCountCorrection ? (
        <AreaCountCorrectionPanel
          items={editableAreaCounts}
          onSelect={onStartAreaCountCorrection}
        />
      ) : null}

      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          onClick={onReturnHome}
          style={{ ...subActionButtonStyle, width: "100%" }}
        >
          トップに戻る
        </button>
      </div>
    </main>
  );
}
