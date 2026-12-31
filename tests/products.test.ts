import assert from "node:assert/strict";
import { test } from "bun:test";
import { parseProduct } from "../src/server/polymarket";
import { makers, productHistory, productName } from "../src/server/products";
import { estimateRelease } from "../src/server/releases";
import { timelineRows } from "../src/server/timeline";

const now = new Date("2026-12-31T18:00:00Z");
const tesla = makers.find(({ slug }) => slug === "tesla")!;

const market = (
	question: string,
	bid: number,
	ask: number,
	lastTradePrice: number | null = null,
) => ({
	question,
	bestBid: bid,
	bestAsk: ask,
	lastTradePrice,
	outcomes: '["Yes","No"]',
	outcomePrices: '["0.5","0.5"]',
	closed: false,
	volume: 100,
});
const optimus = (markets: object[], tags = ["tesla", "optimus"]) => ({
	title: "Will Tesla release Optimus by...?",
	slug: "optimus",
	tags: tags.map((slug) => ({ slug })),
	markets,
});

test("product events give the product's name", () => {
	const names = [
		["Will Tesla release Optimus by...?", "Tesla", "Optimus"],
		["Tesla Roadster delivered by...?", "Tesla", "Roadster"],
		["Base iPhone 18 released by...?", "Apple", "Base iPhone 18"],
		["Will Apple release a foldable iPhone by...?", "Apple", "Foldable iPhone"],
		["Apple Vision Pro 2 released before 2028?", "Apple", "Vision Pro 2"],
		["NVIDIA RTX 6090 released by...?", "NVIDIA", "RTX 6090"],
		["NVIDIA Rubin Ultra Shipments Begin by...?", "NVIDIA", "Rubin Ultra"],
		[
			"Rockstar releases PC version of GTA VI by...?",
			"Rockstar",
			"PC version of GTA VI",
		],
		[
			"Will OpenAI launch a consumer hardware product by...?",
			"OpenAI",
			"Consumer hardware product",
		],
	] as const;
	for (const [title, maker, name] of names) {
		assert.equal(productName(title, maker), name);
	}
	for (const title of [
		"Will Tesla launch robotaxis in California by December 31?",
		"Another GTA VI trailer released by...?",
		"NVIDIA resumes China AI chip shipments by...?",
		"US approves NVIDIA Blackwell sales to China by...?",
		"Will OpenAI launch a token before 2027?",
		"Will Apple release a new product line before 2028?",
		"NVIDIA announces bankruptcy by...?",
		"How many Tesla deliveries in Q4 2026?",
	]) {
		assert.equal(productName(title, "NVIDIA"), null, title);
	}
});

test("a deadline that nobody has priced is not read as an even chance", () => {
	const fresh = parseProduct(
		optimus([
			market("Will Tesla release Optimus by June 30, 2027?", 0.02, 0.98),
		]),
		tesla,
	);
	assert.deepEqual(fresh?.contracts, []);
	assert.equal(fresh?.waiting, true);
	assert.equal(estimateRelease(fresh!, now), null);

	const priced = parseProduct(
		optimus([
			market("Will Tesla release Optimus by March 31, 2027?", 0.02, 0.09),
			market("Will Tesla release Optimus by June 30, 2027?", 0.05, 0.6, 0.12),
		]),
		tesla,
	);
	assert.deepEqual(
		priced?.contracts.map(({ rawProbability }) => rawProbability),
		[0.055, 0.12],
	);
	const release = estimateRelease(priced!, now);
	assert.equal(release?.median, null);
	assert.equal(release?.lastDeadline, "2027-06-30");
});

test("models with a list of their own are not products", () => {
	assert.equal(
		parseProduct(optimus([], ["tesla", "ai-releases"]), tesla),
		null,
	);
});

test("products have their own rows on the timeline", () => {
	const { groups, products } = timelineRows([], [], now, {
		past: productHistory,
		upcoming: [],
	});
	assert.equal(groups.length, 0);
	assert.deepEqual(
		products.map(({ lab, rows }) => [lab, rows.map(({ family }) => family)]),
		[
			["Apple", ["AirTag 2", "Foldable iPhone"]],
			["Rockstar", ["GTA VI"]],
		],
	);
});

test("a product without a date in the chart still has a row", () => {
	const parsed = parseProduct(
		optimus([
			market("Will Tesla release Optimus by June 30, 2027?", 0.02, 0.09),
		]),
		tesla,
	);
	const release = estimateRelease(parsed!, now);
	const { products } = timelineRows([], [], now, {
		past: [],
		upcoming: [release!, { ...release!, name: "Semi", median: "2027-10-23" }],
	});
	assert.equal(products[0]?.lab, "Tesla");
	assert.deepEqual(
		products[0]?.rows.map(({ family, dots }) => [
			family,
			dots[0]?.date,
			dots[0]?.later,
		]),
		[
			["Optimus", "2027-06-30", "undated"],
			["Semi", "2027-10-23", "dated"],
		],
	);
	// Both share one arrow while the company is closed.
	assert.equal(products[0]?.line.length, 1);
	// A model without a date is in the row of its own line.
	const { groups } = timelineRows(
		[],
		[{ ...release!, lab: "openai", name: "GPT Astra 9+" }],
		now,
	);
	assert.equal(groups[0]?.rows[0]?.family, "Astra");
	assert.equal(groups[0]?.rows[0]?.dots[0]?.later, "undated");
	assert.equal(groups[0]?.rows[0]?.dots[0]?.version, "");
});
