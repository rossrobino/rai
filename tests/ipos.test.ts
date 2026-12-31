import assert from "node:assert/strict";
import { test } from "bun:test";
import { estimateIpos, ipoQuestion } from "../src/server/ipos";
import { parseIpoDates } from "../src/server/polymarket";

const now = new Date("2026-12-31T16:00:00Z");
const market = (
	question: string,
	bid: number,
	ask: number,
	volume = 5_000,
) => ({
	question,
	bestBid: bid,
	bestAsk: ask,
	lastTradePrice: (bid + ask) / 2,
	outcomes: '["Yes","No"]',
	outcomePrices: '["0.5","0.5"]',
	volume,
	closed: false,
});
const own = {
	title: "OpenAI IPO by...?",
	slug: "openai-ipo-by",
	description:
		'This market will resolve to "Yes" if OpenAI completes an Initial Public Offering (IPO) by the listed date.',
	markets: [
		market("Will OpenAI IPO by December 31, 2026?", 0, 0.01),
		market("Will OpenAI IPO by March 31 2027?", 0.1, 0.12),
		market("Will OpenAI IPO by June 30, 2027?", 0.59, 0.61),
	],
};
const list = {
	title: "Which companies IPO before 2028?",
	slug: "which-companies-ipo-before-2028",
	description:
		"Each market tracks whether the named company prices an initial public offering (IPO) as defined in the full rules.",
	markets: [
		market("Will OpenAI IPO before 2028?", 0.83, 0.85),
		market("Will Moonshot AI (Kimi) IPO before 2028?", 0.69, 0.71),
		market("Will Anysphere (Cursor) IPO before 2028?", 0.01, 0.99),
	],
};

test("questions give the company and the deadline", () => {
	assert.deepEqual(ipoQuestion("Will OpenAI IPO by June 30 2027?"), {
		name: "OpenAI",
		deadline: "2027-06-30",
	});
	assert.deepEqual(ipoQuestion("Kraken IPO by December 31, 2027?"), {
		name: "Kraken",
		deadline: "2027-12-31",
	});
	assert.deepEqual(ipoQuestion("Will Stripe IPO before 2028?"), {
		name: "Stripe",
		deadline: "2027-12-31",
	});
	assert.equal(ipoQuestion("Will OpenAI file by June 30, 2027?"), null);
});

test("a company's own markets are joined to the list of companies", () => {
	const contracts = [own, list].flatMap(
		(event) => parseIpoDates(event, now) ?? [],
	);
	const [openai, kimi, ...rest] = estimateIpos(contracts, now);

	// The deadline that is about to pass and the empty quote are left out.
	assert.equal(rest.length, 0);
	assert.equal(openai?.slug, "openai");
	assert.deepEqual(
		openai?.contracts.map(({ deadline }) => deadline),
		["2027-03-31", "2027-06-30", "2027-12-31"],
	);
	assert.match(openai?.median ?? "", /^2027-06-1/);
	assert.equal(openai?.url, "https://polymarket.com/event/openai-ipo-by");

	// One deadline is not enough for a date.
	assert.equal(kimi?.slug, "moonshot-ai");
	assert.equal(kimi?.name, "Moonshot AI");
	assert.equal(kimi?.median, null);
	assert.equal(kimi?.lastProbability.toFixed(2), "0.70");
});

test("other IPO events are ignored and changed rules are reported", () => {
	for (const title of [
		"OpenAI IPO Closing Market Cap",
		"OpenAI $1T+ IPO before 2028?",
		"SpaceX IPO: Officially added to S&P 500 by...?",
		"OpenAI files IPO by...?",
	]) {
		assert.equal(parseIpoDates({ ...own, title }, now), null, title);
	}
	assert.throws(
		() => parseIpoDates({ ...own, description: "A filing counts." }, now),
		/rules of .* have changed/,
	);
});
