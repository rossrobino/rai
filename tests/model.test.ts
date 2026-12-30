import assert from "node:assert/strict";
import { test } from "bun:test";
import {
	calculate,
	calculateThresholds,
	combineValuations,
	formatDateTime,
	formatMoney,
	formatPercentChange,
	type Assumptions,
	type Outcome,
	type ThresholdObservation,
} from "../src/server/model";

const defaults: Assumptions = {
	discountRate: 0.1,
	expectedDate: "2027-12-31",
	noIpoCurrentValue: 965_000,
};

function outcome(
	key: string,
	kind: "range" | "no_ipo",
	rawProbability: number,
	representativeValue: number | null,
): Outcome {
	return {
		key,
		label: key,
		kind,
		lower: null,
		upper: null,
		representativeValue,
		rawProbability,
		sourceEvent: "fixture",
		sourceMarket: key,
		sourceQuestion: key,
		selectedMethod: "fixture",
		bid: null,
		ask: null,
		lastTrade: rawProbability,
		volume: null,
		liquidity: null,
		sourceUrl: "https://example.com",
		sourceUpdatedAt: "2026-01-01T00:00:00Z",
		fetchedAt: "2026-01-01T00:00:01Z",
		sortOrder: 1,
	};
}

function threshold(
	direction: "up" | "down",
	value: number,
	rawProbability: number,
	spread = 0.02,
	deadline = "2027-12-31",
): ThresholdObservation {
	return {
		key: `${deadline}-${direction}-${value}`,
		deadline,
		label: `${direction} ${value}`,
		direction,
		value,
		provider: "polymarket",
		rawProbability,
		sourceEvent: "fixture",
		sourceMarket: `${direction}-${value}`,
		sourceQuestion: `Will it reach ${value}?`,
		selectedMethod: "fixture",
		bid: Math.max(0, rawProbability - spread / 2),
		ask: Math.min(1, rawProbability + spread / 2),
		lastTrade: rawProbability,
		volume: null,
		liquidity: null,
		participants: 1,
		sourceUrl: "https://example.com",
		sourceUpdatedAt: "2026-01-01T00:00:00Z",
		fetchedAt: "2026-01-01T00:00:01Z",
	};
}

test("normalizes an underround into a complete distribution", () => {
	const result = calculate(
		[
			outcome("low", "range", 0.2, 100_000),
			outcome("high", "range", 0.3, 300_000),
			outcome("no-ipo", "no_ipo", 0.4, null),
		],
		{ ...defaults, discountRate: 0, noIpoCurrentValue: 50_000 },
		new Date("2026-01-01T12:00:00Z"),
	);

	assert.ok(
		Math.abs(
			result.outcomes.reduce(
				(sum, value) => sum + value.normalizedProbability,
				0,
			) - 1,
		) < 1e-12,
	);
	assert.ok(Math.abs(result.ipoProbability - 5 / 9) < 1e-12);
});

test("discounts only the future IPO branch", () => {
	const result = calculate(
		[
			outcome("low", "range", 0.25, 100_000),
			outcome("high", "range", 0.25, 300_000),
			outcome("no-ipo", "no_ipo", 0.5, null),
		],
		{
			...defaults,
			discountRate: 0.1,
			expectedDate: "2027-01-01",
			noIpoCurrentValue: 50_000,
		},
		new Date("2026-01-01T12:00:00Z"),
	);

	assert.equal(result.conditionalIpoValue, 200_000);
	assert.equal(result.noIpoCurrentValue, 50_000);
	assert.ok(
		Math.abs(
			result.presentImpliedValue -
				(0.5 * result.discountedIpoValue + 0.5 * 50_000),
		) < 1e-9,
	);
});

test("uses only IPO odds when no market tracks the private value", () => {
	const result = (ipo: number) =>
		calculate(
			[
				outcome("low", "range", ipo / 2, 100_000),
				outcome("high", "range", ipo / 2, 300_000),
				outcome("no-ipo", "no_ipo", 1 - ipo, null),
			],
			{ ...defaults, noIpoCurrentValue: null },
			new Date("2026-01-01T12:00:00Z"),
		);

	assert.equal(result(0.5).presentImpliedValue, result(0.5).discountedIpoValue);
	assert.throws(() => result(0.05), /too unlikely/);
});

test("rejects invalid probabilities and past dates", () => {
	assert.throws(() =>
		calculate(
			[outcome("bad", "range", -0.1, 100_000)],
			defaults,
			new Date("2026-01-01T12:00:00Z"),
		),
	);
	assert.throws(() =>
		calculate(
			[outcome("valid", "range", 1, 100_000)],
			{ ...defaults, expectedDate: "2025-01-01" },
			new Date("2026-01-01T12:00:00Z"),
		),
	);
});

// Chances of touching each target from a value of 100 when the log of the value
// has a standard deviation of 0.3 at the deadline.
const targets = [
	threshold("down", 70, 0.2345),
	threshold("down", 80, 0.457),
	threshold("down", 90, 0.7254),
	threshold("up", 110, 0.7507),
	threshold("up", 130, 0.3818),
	threshold("up", 150, 0.1765),
];

test("recovers the current value from targets on both sides", () => {
	const result = calculateThresholds(targets);

	assert.ok(Math.abs(result.value - 100) < 1, String(result.value));
	assert.ok(result.low <= result.value && result.value <= result.high);
	assert.equal(result.lower, 90);
	assert.equal(result.upper, 110);
	for (const { rawProbability, fittedProbability } of result.thresholds) {
		assert.ok(Math.abs(rawProbability - fittedProbability) < 0.05);
	}
});

test("follows a fall in value", () => {
	const lower = calculateThresholds([
		threshold("down", 70, 0.4),
		threshold("down", 80, 0.65),
		threshold("down", 90, 0.95),
		threshold("up", 110, 0.55),
		threshold("up", 130, 0.25),
	]);

	assert.ok(lower.value < calculateThresholds(targets).value - 3);
	assert.ok(lower.value > 90);
});

test("deadlines share one value but keep their own movement", () => {
	// The same company six months out, when its value has moved less.
	const sooner = [
		threshold("down", 80, 0.2887, 0.02, "2027-06-30"),
		threshold("down", 90, 0.6157, 0.02, "2027-06-30"),
		threshold("up", 110, 0.6501, 0.02, "2027-06-30"),
		threshold("up", 130, 0.2116, 0.02, "2027-06-30"),
	];
	const both = calculateThresholds([...targets, ...sooner]);
	const one = calculateThresholds(targets);

	assert.ok(Math.abs(both.value - 100) < 1, String(both.value));
	assert.ok(both.high - both.low <= one.high - one.low);
	for (const { rawProbability, fittedProbability } of both.thresholds) {
		assert.ok(Math.abs(rawProbability - fittedProbability) < 0.05);
	}
});

test("wide quotes move the value less than tight ones", () => {
	const change = (spread: number) =>
		Math.abs(
			calculateThresholds([
				...targets.filter(({ value }) => value !== 110),
				threshold("up", 110, 0.35, spread),
			]).value - calculateThresholds(targets).value,
		);

	assert.ok(change(0.6) < change(0.02));
});

test("requires open, consistent targets on both sides", () => {
	assert.throws(() => calculateThresholds([]));
	assert.throws(() =>
		calculateThresholds(targets.filter(({ direction }) => direction === "up")),
	);
	assert.throws(() =>
		calculateThresholds([
			threshold("down", 120, 0.5),
			threshold("up", 110, 0.5),
		]),
	);
	assert.throws(() =>
		calculateThresholds([
			threshold("down", 90, 1.5),
			threshold("up", 110, 0.5),
		]),
	);
});

test("formats headline values to two decimal places", () => {
	assert.equal(formatMoney(750), "$750M");
	assert.equal(formatMoney(75_000), "$75B");
	assert.equal(formatMoney(1_350_000), "$1.35T");
	assert.equal(formatMoney(1_420_000, true), "$1.42T");
	assert.equal(formatMoney(75_000, true), "$75.00B");
});

test("formats signed daily changes to two decimal places", () => {
	assert.equal(formatPercentChange(0.01425), "+1.43%");
	assert.equal(formatPercentChange(-0.01425), "-1.43%");
	assert.equal(formatPercentChange(-0.000001), "0.00%");
});

test("formats timestamps in US Eastern Time", () => {
	assert.equal(
		formatDateTime("2026-07-30T18:15:00Z"),
		"Jul 30, 2026, 2:15 PM EDT",
	);
	assert.equal(
		formatDateTime("2026-01-15T18:15:00Z"),
		"Jan 15, 2026, 1:15 PM EST",
	);
});

test("combines current-equivalent methods within evidence families", () => {
	const result = combineValuations([
		{
			family: "prediction-market",
			familyWeight: 1,
			value: 100,
			weight: 1,
		},
		{
			family: "prediction-market",
			familyWeight: 1,
			value: 200,
			weight: 3,
		},
	]);

	assert.equal(result.value, 175);
	assert.equal(result.low, 100);
	assert.equal(result.high, 200);
	assert.equal(result.methods, 2);
});

test("normalizes methods before weighting evidence families", () => {
	const result = combineValuations([
		{
			family: "prediction-market",
			familyWeight: 1,
			value: 100,
			weight: 1,
		},
		{
			family: "prediction-market",
			familyWeight: 1,
			value: 200,
			weight: 1,
		},
		{
			family: "fundamentals",
			familyWeight: 3,
			value: 250,
			weight: 1,
		},
	]);

	assert.equal(result.value, 225);
	assert.equal(result.families.length, 2);
});
