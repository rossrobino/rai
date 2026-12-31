import assert from "node:assert/strict";
import { test } from "bun:test";
import {
	estimateGpuPrice,
	forecastGpuPrices,
	gpuPrice,
	gpuTitle,
	type GpuMarket,
} from "../src/server/gpu-prices";
import { parseGpuMarket } from "../src/server/polymarket";
import { formatRange, priceChart } from "../src/server/price-chart";

const market = (
	chip: string,
	month: string,
	odds: [price: number, rawProbability: number][],
): GpuMarket => ({
	chip,
	month,
	url: "https://polymarket.com/event/example",
	contracts: odds.map(([price, rawProbability]) => ({
		price,
		rawProbability,
		bid: null,
		ask: null,
		volume: null,
	})),
});

const odds: [number, number][] = [
	[9, 0.2],
	[7, 0.6],
	[8, 0.4],
	[5, 0.9],
];

test("titles and questions give the chip, month, and price", () => {
	assert.deepEqual(gpuTitle("RTX 5090 average rental price in June 2027?"), {
		chip: "RTX 5090",
		label: "June 2027",
		month: "2027-06",
	});
	assert.equal(gpuTitle("GPU rental prices (H100) end of 2026?"), null);
	assert.equal(gpuTitle("H100 average rental price in Q3 2027?"), null);
	assert.equal(
		gpuPrice(
			"Will the average Ornn B200 rental price in June be above $1,014.50?",
		),
		1014.5,
	);
	assert.equal(gpuPrice("Will it be between $2 and $3?"), null);
});

test("the expected price is where the odds cross 50%", () => {
	const price = estimateGpuPrice(market("B200", "2027-06", odds));
	assert.ok(price);
	assert.equal(price.median.toFixed(2), "7.50");
	assert.equal(price.low?.toFixed(2), "6.00");
	assert.equal(price.high?.toFixed(2), "8.75");
});

test("conflicting odds are put in order", () => {
	const price = estimateGpuPrice(
		market("B200", "2027-06", [
			[6, 0.8],
			[7, 0.45],
			[8, 0.55],
			[9, 0.1],
		]),
	);
	assert.equal(price?.median.toFixed(2), "7.00");
});

test("prices the markets do not reach are left open", () => {
	const wide = estimateGpuPrice(
		market("B200", "2027-06", [
			[4, 0.7],
			[8, 0.4],
		]),
	);
	assert.equal(wide?.high, null);
	assert.equal(formatRange(wide!), "over $3.33");
	assert.equal(estimateGpuPrice(market("B200", "2027-06", [[4, 0.7]])), null);
});

test("a settled month becomes a past price, and stale chips are dropped", () => {
	const now = new Date("2027-01-10");
	const forecasts = forecastGpuPrices(
		[
			market("B200", "2027-06", odds),
			market("B200", "2027-01", odds),
			market("B200", "2026-12", [
				[8.2, 1],
				[8.4, 0],
				[8.6, 0],
			]),
			market("H100", "2027-02", [
				[2, 0.8],
				[3, 0.2],
			]),
			market("H100", "2027-03", [
				[2, 0.8],
				[3, 0.2],
			]),
			market("A100", "2026-12", odds),
		],
		now,
	);
	assert.deepEqual(
		forecasts.map(({ chip }) => chip),
		["H100", "B200"],
	);
	const [, b200] = forecasts;
	assert.deepEqual(
		b200!.prices.map(({ month, past }) => [month, past]),
		[
			["2026-12", true],
			["2027-01", false],
			["2027-06", false],
		],
	);
	assert.equal(b200!.prices[0]!.median.toFixed(2), "8.30");
	assert.equal(b200!.current.month, "2027-01");

	for (const forecast of forecasts) {
		const { points, ticks, seasons } = priceChart(forecast, forecasts);
		assert.ok(ticks.length >= 2 && ticks.length <= 5);
		assert.ok(seasons.some(({ label }) => label === "2027"));
		for (const { x, y, yLow, yHigh } of points) {
			assert.ok(x > 8 && x < 96);
			assert.ok(yHigh <= y && y <= yLow);
		}
	}
});

const event = (over: Record<string, unknown> = {}) => ({
	title: "B200 average rental price in June 2027?",
	slug: "b200-june",
	description:
		'This market will resolve to "Yes" if the average Ornn B200 index value in June 2027 is above the specified price.',
	markets: [6, 7, 8].map((price, i) => ({
		question: `Will the average Ornn B200 rental price in June 2027 be above $${price}.00?`,
		outcomes: '["Yes","No"]',
		outcomePrices: i === 2 ? '["0","1"]' : '["1","0"]',
		closed: true,
	})),
	...over,
});

test("settled events are read from their results", () => {
	assert.equal(parseGpuMarket({ title: "Something else?" }), null);
	const parsed = parseGpuMarket(event());
	assert.deepEqual(
		parsed?.contracts.map(({ rawProbability }) => rawProbability),
		[1, 1, 0],
	);
	assert.equal(parsed?.month, "2027-06");
});

test("an event whose rules changed is reported, not guessed", () => {
	assert.throws(
		() => parseGpuMarket(event({ description: "The highest price in June." })),
		/rules of .* have changed/,
	);
	assert.throws(() => parseGpuMarket(event({ markets: [] })), /too few/);
});
