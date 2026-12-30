import assert from "node:assert/strict";
import test from "node:test";
import type {
	PredictionIpoMethod,
	PredictionThresholdMethod,
} from "../src/server/company-schema";
import {
	fetchCompanyMarkets,
	fetchThresholdMarkets,
} from "../src/server/polymarket";

const method = (slug: string) =>
	({
		data: {
			events: [
				{ id: slug, slug, url: "", api: `https://test.invalid/${slug}` },
			],
			outcomes: [],
		},
	}) as unknown as PredictionIpoMethod;

const answer = (slug: string) =>
	Response.json({ slug, title: "Title", description: "Rules", markets: [] });

test("a failed Polymarket request is tried once more, and no more than that", async (t) => {
	const statuses = [503, 200, 503, 503];
	const mock = t.mock.method(globalThis, "fetch", async (input: string) =>
		statuses.shift() === 200
			? answer(input.split("/").at(-1) ?? "")
			: new Response(null, { status: 503 }),
	);

	// the second try answers, so any error is about the empty test event
	await fetchCompanyMarkets(method("recovers")).catch((error: Error) =>
		assert.doesNotMatch(error.message, /HTTP 503/),
	);
	assert.equal(mock.mock.callCount(), 2);

	await assert.rejects(fetchCompanyMarkets(method("down")), /HTTP 503/);
	assert.equal(mock.mock.callCount(), 4);
});

const rules =
	"Resolves on the valuation reported by Nasdaq Private Market, LLC by December 31, 2027.";

const target = (
	groupItemTitle: string,
	values: Record<string, unknown> = {},
) => ({
	groupItemTitle,
	question: `Will it hit ${groupItemTitle}?`,
	slug: "target",
	conditionId: "0x0",
	description: rules,
	outcomes: '["Yes", "No"]',
	outcomePrices: '["0.5", "0.5"]',
	closed: false,
	...values,
});

const targets = (slug: string) =>
	({
		data: {
			provider: "polymarket",
			deadline: "2027-12-31",
			events: [
				{ id: slug, slug, url: "", api: `https://test.invalid/${slug}` },
			],
		},
	}) as unknown as PredictionThresholdMethod;

function serve(t: test.TestContext, markets: unknown[], description = rules) {
	t.mock.method(globalThis, "fetch", async (input: string) =>
		Response.json({
			slug: input.split("/").at(-1),
			title: "Title",
			description,
			markets,
		}),
	);
}

test("open valuation targets are discovered in both directions", async (t) => {
	serve(t, [
		target("↑$1.25T", { bestBid: 0.4, bestAsk: 0.5 }),
		target("↓$950B", { bestBid: 0.2, bestAsk: 0.7, lastTradePrice: 0.3 }),
		target("↓$900B", { bestBid: 0.2, bestAsk: 0.4, lastTradePrice: 0.9 }),
		target("↑$1.0T", { closed: true }),
	]);
	const result = await fetchThresholdMarkets(targets("discovers"), false);

	assert.deepEqual(
		result.map(({ direction, value, rawProbability, selectedMethod }) => [
			direction,
			value,
			rawProbability,
			selectedMethod,
		]),
		[
			["up", 1_250_000, 0.45, "Displayed bid–ask midpoint"],
			// a wide quote falls back to the last trade, kept inside the quote
			["down", 950_000, 0.3, "Last trade"],
			["down", 900_000, 0.4, "Last trade"],
		],
	);
});

test("valuation targets are rejected when the source rules change", async (t) => {
	serve(t, [target("↑$1T")], rules.replace("2027", "2028"));
	await assert.rejects(
		fetchThresholdMarkets(targets("changed"), false),
		/no longer match/,
	);
});
