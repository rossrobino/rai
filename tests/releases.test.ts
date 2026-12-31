import assert from "node:assert/strict";
import { mock, spyOn, test } from "bun:test";
import { fetchReleaseMarkets } from "../src/server/polymarket";
import {
	compareReleases,
	estimateRelease,
	releaseDeadline,
	releaseName,
	type Release,
} from "../src/server/releases";

const now = new Date("2027-01-01T00:00:00Z");

function release(prices: Array<[string, number]>, lab = "anthropic") {
	return estimateRelease(
		{
			name: "Model",
			lab,
			url: "",
			contracts: prices.map(([deadline, rawProbability]) => ({
				deadline,
				rawProbability,
				bid: null,
				ask: null,
				volume: null,
			})),
		},
		now,
	);
}

test("model names drop the question wording around them", () => {
	for (const [title, name] of [
		["Next Fable Model (5.3+) released by...?", "Fable 5.3+"],
		["Next Mythos Model (5.3+) made available by...?", "Mythos 5.3+"],
		["Next Google Gemini Pro Model released by...?", "Google Gemini Pro"],
		[
			"Next general-purpose Gemini model released by...?",
			"General-purpose Gemini",
		],
		["Kimi K4 released by…?", "Kimi K4"],
		["SSI public model released by…?", "SSI public model"],
	] as const) {
		assert.equal(releaseName(title), name);
	}
});

test("deadlines come from the question", () => {
	assert.equal(
		releaseDeadline("Next Claude Haiku released by January 31, 2027?"),
		"2027-01-31",
	);
	assert.equal(releaseDeadline("Released on January 31, 2027?"), null);
	assert.equal(releaseDeadline("OpenAI social network in 2026?"), null);
});

test("the expected date is interpolated where the curve crosses 50%", () => {
	const result = release([
		["2027-01-30", 0.8],
		["2027-01-10", 0.2],
	]);
	assert.equal(result?.early, "2027-01-12");
	assert.equal(result?.median, "2027-01-20");
	assert.equal(result?.late, "2027-01-29");
});

test("dates past the last deadline are not extrapolated", () => {
	const result = release([
		["2026-12-31", 0.9],
		["2027-01-31", 0.4],
	]);
	assert.equal(result?.contracts.length, 1);
	assert.equal(result?.median, null);
	assert.equal(result?.lastDeadline, "2027-01-31");
	assert.equal(release([["2026-12-31", 0.9]]), null);
});

test("a later deadline is never less likely than an earlier one", () => {
	const result = release([
		["2027-01-31", 0.6],
		["2027-02-28", 0.4],
	]);
	assert.deepEqual(
		result?.contracts.map(({ probability }) => probability),
		[0.5, 0.5],
	);
	assert.equal(result?.median, "2027-01-31");
});

test("releases are listed in chronological order, undated ones last", () => {
	const all = [
		release([["2027-01-31", 0.1]]),
		release([["2027-03-31", 0.9]]),
		release([["2027-01-31", 0.9]]),
		release([["2027-01-31", 0.4]]),
	].filter((value): value is Release => value != null);
	assert.deepEqual(all.toSorted(compareReleases), [
		all[2],
		all[1],
		all[3],
		all[0],
	]);
});

test("only dated model release events from known labs are kept", async () => {
	const event = (value: object) => ({
		title: "Next Fable Model (5.3+) released by...?",
		slug: "fable",
		description: "To count, a qualifying model must have a name.",
		tags: [{ slug: "anthropic" }],
		markets: [
			{
				question: "Released by December 31, 2026?",
				closed: true,
				outcomePrices: '["0", "1"]',
			},
			// The end date disagrees with the question on purpose.
			{
				question: "Released by January 31, 2027?",
				endDate: "2027-04-01T03:59:00Z",
				bestBid: 0.5,
				bestAsk: 0.7,
				volume: "12.5",
			},
			{ question: "Released by February 28, 2027?", bestBid: 2, bestAsk: 1 },
		],
		...value,
	});
	spyOn(globalThis, "fetch").mockImplementation((async () =>
		Response.json([
			event({}),
			event({ description: "A qualifying feature must launch." }),
			event({ tags: [{ slug: "unknown-lab" }] }),
			event({ markets: [{ question: "January 1?", lastTradePrice: 0.1 }] }),
		])) as unknown as typeof fetch);

	const { markets } = await fetchReleaseMarkets();
	mock.restore();
	assert.deepEqual(markets, [
		{
			name: "Fable 5.3+",
			lab: "anthropic",
			url: "https://polymarket.com/event/fable",
			waiting: false,
			contracts: [
				{
					deadline: "2027-01-31",
					rawProbability: 0.6,
					bid: 0.5,
					ask: 0.7,
					volume: 12.5,
				},
			],
		},
	]);
});

test("the methodology's worked example matches the calculation", async () => {
	const release = estimateRelease(
		{
			name: "Example",
			lab: "openai",
			url: "",
			contracts: [
				["2027-01-31", 0.3],
				["2027-02-28", 0.7],
			].map(([deadline, rawProbability]) => ({
				deadline: String(deadline),
				rawProbability: Number(rawProbability),
				bid: null,
				ask: null,
				volume: null,
			})),
		},
		new Date("2027-01-01T12:00:00Z"),
	);
	assert.equal(release?.median, "2027-02-14");
	assert.match(
		await Bun.file(
			"src/content/methods/prediction-market-release-dates.md",
		).text(),
		/30% chance by January 31 and 70% by February 28[^.]*on February 14\./,
	);
});
