import assert from "node:assert/strict";
import { afterEach, mock, spyOn, test } from "bun:test";

const now = new Date("2027-01-10T12:00:00Z");
const deadline = "2027-12-31";

/** Loads the module again, so each test starts with an empty request cache. */
let copy = 0;
function load(): Promise<typeof import("../src/server/polymarket")> {
	return import(`../src/server/polymarket?copy=${copy++}`);
}

afterEach(() => mock.restore());

function stub(respond: (input: string) => Promise<Response>) {
	return spyOn(globalThis, "fetch").mockImplementation(
		respond as unknown as typeof fetch,
	);
}

function serve(tags: Record<string, unknown[]>) {
	return stub(async (input) =>
		Response.json(
			tags[new URL(input).searchParams.get("tag_slug") ?? ""] ?? [],
		),
	);
}

const market = (groupItemTitle: string, values = {}) => ({
	groupItemTitle,
	question: `Will it be ${groupItemTitle}?`,
	slug: groupItemTitle,
	conditionId: "0x0",
	outcomes: '["Yes", "No"]',
	outcomePrices: '["0.5", "0.5"]',
	closed: false,
	...values,
});

const targets = (name: string, date = "December 31, 2027", values = {}) => ({
	title: `Will ${name} valuation hit __ by ${date}?`,
	slug: `${name}-${date}`,
	description: `Resolves on the figure reported by Nasdaq Private Market, LLC between market creation and ${date}.`,
	markets: [market("↑$1T"), market("↓$900B")],
	...values,
});

const ladder = (name: string, values = {}) => ({
	title: `${name} IPO Closing Market Cap`,
	slug: `${name}-ladder`,
	description: "If no IPO occurs by December 31, 2027, 11:59 PM ET, ...",
	volume: 100_000,
	markets: [
		market("No IPO before 2028"),
		market("$1T+"),
		market("<500B"),
		market("500–750B"),
		market("$750B-$1T"),
	],
	...values,
});

test("a failed Polymarket request is tried once more, and no more than that", async () => {
	const statuses = [503, 200, 503, 503];
	const fetched = stub(async () =>
		statuses.shift() === 200
			? Response.json([])
			: new Response(null, { status: 503 }),
	);

	await (await load()).fetchReleaseMarkets();
	assert.equal(fetched.mock.calls.length, 2);

	await assert.rejects((await load()).fetchReleaseMarkets(), /HTTP 503/);
	assert.equal(fetched.mock.calls.length, 4);
});

test("companies are discovered from their open markets", async () => {
	serve({
		privates: [
			targets("OpenAI's"),
			targets("OpenAI’s", "June 30, 2027"),
			targets("Epic Games'"),
			// in its last days, its price only reflects expiry
			targets("Expiring's", "January 15, 2027"),
			{ title: "Anduril vs Boeing - higher valuation?", markets: [] },
		],
		ipos: [
			ladder("OpenAI"),
			ladder("Discord"),
			// placeholder quotes that hardly anyone has traded
			ladder("Stripe", { volume: 900 }),
			{ title: "OpenAI IPO by...?", markets: [] },
		],
	});
	const { discoverCompanies } = await load();
	const result = await discoverCompanies(now);

	assert.deepEqual(
		result.companies.map((company) => [
			company.slug,
			company.name,
			company.targets.map(({ deadline }) => deadline),
			company.ladder?.slug,
		]),
		[
			["openai", "OpenAI", ["2027-06-30", deadline], "OpenAI-ladder"],
			["epic-games", "Epic Games", [deadline], undefined],
			["discord", "Discord", [], "Discord-ladder"],
		],
	);
	assert.deepEqual(result.unrecognized, []);
});

test("companies with a confirmed IPO are reported as listed", async () => {
	const closed = (yes: number) => ({
		closed: true,
		outcomePrices: JSON.stringify([String(yes), String(1 - yes)]),
	});
	serve({
		ipos: [
			{
				title: "Which companies IPO before 2028?",
				markets: [
					market("Anthropic", closed(1)),
					market("Brex", closed(0)),
					market("Moonshot AI (Kimi)", closed(1)),
					market("Stripe"),
				],
			},
		],
	});
	const { discoverCompanies } = await load();

	assert.deepEqual(
		[...(await discoverCompanies(now)).listed],
		["anthropic", "moonshot-ai"],
	);
});

test("markets that change format are reported instead of guessed", async () => {
	const event = targets("Stripe's");
	serve({
		privates: [
			{ ...event, title: "How high will Stripe's valuation hit?" },
			{ ...event, description: "Resolves on press reports in 2027." },
			{ ...event, markets: [market("above 200")] },
		],
		ipos: [ladder("Gap", { markets: [market("<1B"), market("2B+")] })],
	});
	const { discoverCompanies } = await load();
	const result = await discoverCompanies(now);

	assert.equal(result.companies.length, 0);
	assert.equal(result.unrecognized.length, 4);
});

test("open targets are read in both directions", async () => {
	serve({
		privates: [
			targets("OpenAI's", undefined, {
				markets: [
					market("↑$1.25T", { bestBid: 0.4, bestAsk: 0.5 }),
					market("↓$950B", { bestBid: 0.2, bestAsk: 0.7, lastTradePrice: 0.3 }),
					market("↓$900B", { bestBid: 0.2, bestAsk: 0.4, lastTradePrice: 0.9 }),
					// already reached, and a crossed quote
					market("↑$1.0T", { closed: true }),
					market("↑$2T", { bestBid: 0.6, bestAsk: 0.5 }),
				],
			}),
		],
	});
	const { discoverCompanies, fetchTargets } = await load();
	const { companies } = await discoverCompanies(now);
	const result = await fetchTargets(companies[0]?.targets ?? [], false);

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

test("an IPO ladder is ordered and its open brackets get a value", async () => {
	serve({ ipos: [ladder("OpenAI")] });
	const { discoverCompanies, fetchLadder } = await load();
	const source = (await discoverCompanies(now)).companies[0]?.ladder;
	assert.ok(source);

	assert.deepEqual(
		(await fetchLadder(source)).map(({ label, representativeValue }) => [
			label,
			representativeValue,
		]),
		[
			["Under $500B", 375_000],
			["$500B–$750B", 625_000],
			["$750B–$1T", 875_000],
			["Over $1T", 1_200_000],
			["No IPO by Dec 31, 2027", null],
		],
	);
});
