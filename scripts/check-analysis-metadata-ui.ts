import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DAY_BEFORE_HOLIDAY_NOTICE_TEXT,
  HOLIDAY_BEFORE_NORMAL_WEEKDAY_NOTICE_TEXT,
  THREE_DAY_HOLIDAY_MIDDLE_NOTICE_TEXT,
} from "../src/components/common/DayBeforeHolidayNotice.ts";
import { shouldShowDayBeforeHolidayNotice } from "../src/domain/dayBeforeHolidayNotice.ts";
import {
  createDefaultHourlyForecasts,
  resolveWeatherInputForDiscount,
} from "../src/domain/hourlyWeather.ts";
import {
  getBasisGuideDisplay,
  getIndividualAmountReferenceContext,
} from "../src/domain/weekdayBase.ts";
import type { DiscountTime } from "../src/domain/types.ts";

type TestEntry = { name: string; run: () => void | Promise<void> };
const tests: TestEntry[] = [];

function test(name: string, run: TestEntry["run"]): void {
  tests.push({ name, run });
}

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function referenceText(params: {
  date: string;
  weekday: number;
  discountTime?: DiscountTime;
}): string {
  const discountTime = params.discountTime ?? "17";
  return getBasisGuideDisplay({
    date: params.date,
    weekday: params.weekday,
    discountTime,
    weather: resolveWeatherInputForDiscount(
      {
        hourlyForecasts: createDefaultHourlyForecasts(),
        afterRainSky: null,
      },
      discountTime,
    ),
  }).referenceText;
}

test("天候確認画面は行名だけを天気へ変更", () => {
  const weatherPanel = source(
    "src/components/screens/WeatherConfirmationPanel.tsx",
  );
  assert.match(weatherPanel, /入力した天候を確認してください/);
  assert.match(weatherPanel, /aria-label="入力した天候の確認"/);
  assert.match(weatherPanel, /<th scope="row" style=\{rowHeaderStyle\}>\s*天気/);
  assert.doesNotMatch(
    weatherPanel,
    /<th scope="row" style=\{rowHeaderStyle\}>\s*天候/,
  );

  // 確認画面以外の既存UI用語まで一括置換していないことを確認する。
  assert.match(source("src/components/screens/StartScreen.tsx"), />天候</);
});

test("個別量の通常日は実曜日・同時刻を表示", () => {
  const context = getIndividualAmountReferenceContext({
    date: "2026-08-18",
    weekday: 2,
    discountTime: "17",
  });
  assert.deepEqual(
    {
      kind: context.kind,
      comparisonMode: context.comparisonMode,
      referenceWeekday: context.referenceWeekday,
      referenceWeekdayGroup: context.referenceWeekdayGroup,
      reason: context.reason,
    },
    {
      kind: "actual_weekday",
      comparisonMode: "weekday",
      referenceWeekday: 2,
      referenceWeekdayGroup: null,
      reason: "actual_weekday",
    },
  );
  assert.equal(
    referenceText({ date: "2026-08-18", weekday: 2 }),
    "8月の火曜日の17時を基準に考えて",
  );
});

test("個別量の祝日前日は金曜単体を参照", () => {
  const context = getIndividualAmountReferenceContext({
    date: "2026-11-02",
    weekday: 1,
    discountTime: "17",
  });
  assert.equal(context.kind, "next_holiday_weekday");
  assert.equal(context.comparisonMode, "weekday");
  assert.equal(context.referenceWeekday, 5);
  assert.equal(context.referenceWeekdayGroup, null);
  assert.equal(
    referenceText({ date: "2026-11-02", weekday: 1 }),
    "11月の金曜日の17時を基準に考えて",
  );
});

test("個別量の祝日当日は日曜日を参照", () => {
  const context = getIndividualAmountReferenceContext({
    date: "2026-07-20",
    weekday: 1,
    discountTime: "17",
  });
  assert.equal(context.kind, "holiday");
  assert.equal(context.comparisonMode, "weekday");
  assert.equal(context.referenceWeekday, 0);
  assert.equal(context.referenceWeekdayGroup, null);
  assert.equal(
    referenceText({ date: "2026-07-20", weekday: 1 }),
    "7月の日曜日の17時を基準に考えて",
  );
});

test("三連休中日の既存特殊基準を祝日前日より優先", () => {
  const context = getIndividualAmountReferenceContext({
    date: "2026-07-19",
    weekday: 0,
    discountTime: "17",
  });
  assert.equal(context.kind, "three_day_holiday_middle");
  assert.equal(context.comparisonMode, "three_day_holiday_middle");
  assert.deepEqual(context.referenceWeekdays, [5, 0]);
  assert.equal(context.referenceWeekday, null);
  assert.equal(context.referenceWeekdayGroup, null);
  assert.equal(
    referenceText({ date: "2026-07-19", weekday: 0 }),
    "7月の金曜日と日曜日の中間の17時を基準に考えて",
  );
});

test("長期連休中の17時は金曜単体、15時は日曜単体とし旧夜枠の祝日基準を維持", () => {
  const context = getIndividualAmountReferenceContext({
    date: "2026-05-04",
    weekday: 1,
    discountTime: "17",
  });
  assert.equal(context.kind, "next_holiday_weekday");
  assert.equal(context.comparisonMode, "weekday");
  assert.equal(context.referenceWeekday, 5);
  assert.equal(context.referenceWeekdayGroup, null);
  assert.equal(context.referenceText, "金曜日の17時を基準に考えて");
  const at15 = getIndividualAmountReferenceContext({ date: "2026-05-04", weekday: 1, discountTime: "15" });
  assert.equal(at15.kind, "next_holiday_weekday");
  assert.equal(at15.referenceWeekday, 0);
  assert.equal(at15.referenceText, "日曜日の15時を基準に考えて");
  for (const [discountTime, timeText] of [
    ["18", "18時30分"], ["19", "19時30分"], ["20", "20時30分"],
  ] as const) {
    const unchanged = getIndividualAmountReferenceContext({ date: "2026-05-04", weekday: 1, discountTime });
    assert.equal(unchanged.kind, "holiday");
    assert.equal(unchanged.referenceWeekday, 0);
    assert.equal(unchanged.referenceWeekdayGroup, null);
    assert.equal(unchanged.referenceText, `日曜日の${timeText}を基準に考えて`);
  }
  assert.equal(
    shouldShowDayBeforeHolidayNotice({
      sessionDate: "2026-05-04",
      discountTime: "17",
    }),
    false,
  );
});

test("三連休は初日17時に金曜、中日15時に日曜を使い最終日を維持", () => {
  const first = getIndividualAmountReferenceContext({
    date: "2026-07-18",
    weekday: 6,
    discountTime: "17",
  });
  assert.equal(first.kind, "next_holiday_weekday");
  assert.equal(first.referenceText, "金曜日の17時を基準に考えて");

  const middleAt15 = getIndividualAmountReferenceContext({
    date: "2026-07-19",
    weekday: 0,
    discountTime: "15",
  });
  assert.equal(middleAt15.kind, "next_holiday_weekday");
  assert.equal(middleAt15.referenceText, "日曜日の15時を基準に考えて");

  const last = getIndividualAmountReferenceContext({
    date: "2026-07-20",
    weekday: 1,
    discountTime: "17",
  });
  assert.equal(last.kind, "holiday");
  assert.equal(last.referenceText, "日曜日の17時を基準に考えて");
});

test("祝日説明は指示ではなく適用中基準の受動説明", () => {
  for (const text of [
    DAY_BEFORE_HOLIDAY_NOTICE_TEXT,
    HOLIDAY_BEFORE_NORMAL_WEEKDAY_NOTICE_TEXT,
    THREE_DAY_HOLIDAY_MIDDLE_NOTICE_TEXT,
  ]) {
    assert.match(text, /基準になっています/);
    assert.doesNotMatch(text, /判断してください/);
  }
});

test("夏季モードの個別量表示に営業月の接頭辞を付ける", () => {
  const rateScreen = source("src/components/screens/RateDisplayScreen.tsx");
  const router = source("src/app/AppRouter.tsx");
  const guide = getBasisGuideDisplay({
    date: "2026-08-04",
    weekday: 2,
    discountTime: "17",
    demandCycle: "summer",
    weather: resolveWeatherInputForDiscount(
      {
        hourlyForecasts: createDefaultHourlyForecasts(),
        afterRainSky: null,
      },
      "17",
    ),
  });
  assert.equal(guide.referenceConditionLabel, "8月・火曜日・17時");
  assert.match(rateScreen, /basisGuide\.referenceConditionLabel/);
  assert.match(router, /<RateDisplayScreen[\s\S]*?demandCycle=\{derived\.demandCycle\}/);
});

test("夏季モードの手動エリア判定へ基準を明示", () => {
  const areaScreen = source("src/components/screens/AreaJudgeScreen.tsx");
  const router = source("src/app/AppRouter.tsx");
  assert.match(areaScreen, /demandCycle === "summer"/);
  assert.match(areaScreen, /残数基準で手動判定します。/);
  assert.doesNotMatch(areaScreen, /夏の残数基準|今年の夏季モード/);
  assert.doesNotMatch(areaScreen, /夏の\{weekdayText\}・\{timeText\}/);
  assert.match(router, /<AreaJudgeScreen[\s\S]*?demandCycle=\{derived\.demandCycle\}/);
});

test("迷ったら案内は商品判断と手動エリア判定で用途を分ける", () => {
  const areaScreen = source("src/components/screens/AreaJudgeScreen.tsx");
  const rateScreen = source("src/components/screens/RateDisplayScreen.tsx");
  const judgeHint = source("src/components/common/JudgeHintDialog.tsx");
  assert.match(areaScreen, /<ManualAreaJudgeHint demandCycle=\{demandCycle\} \/>/);
  assert.doesNotMatch(areaScreen, /<JudgeHintDialog/);
  assert.match(rateScreen, /迷ったら…/);
  assert.match(rateScreen, /showJudgeHint/);
  assert.match(rateScreen, /JudgeHintDialog/);
  assert.match(rateScreen, /<JudgeHintDialog[\s\S]*?purpose="product"/);
  assert.match(rateScreen, /<ManualAreaJudgeHint demandCycle=\{demandCycle\} \/>/);
  assert.match(judgeHint, /purpose: "product" \| "manual-area"/);
  assert.doesNotMatch(judgeHint, /compact/);
  assert.doesNotMatch(judgeHint, /アウトパック/);
  assert.match(judgeHint, /大パックだけ値引/);
  assert.match(judgeHint, /近いものだけ値引/);
});

let passed = 0;
for (const entry of tests) {
  try {
    await entry.run();
    passed += 1;
    console.log(`PASS: ${entry.name}`);
  } catch (error) {
    console.error(`FAIL: ${entry.name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

const summary = `${passed}/${tests.length} analysis metadata UI checks passed`;
if (process.exitCode) console.error(summary);
else console.log(summary);
