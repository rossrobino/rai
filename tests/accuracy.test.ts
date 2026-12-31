import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "bun:test";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
	oddsLean,
	releaseOn,
	scoreDates,
	scoreOdds,
	summarizeDates,
	type DecidedMarket,
} from "../src/server/accuracy";
import { placeMisses } from "../src/server/accuracy-chart";
import {
	getReleaseOdds,
	oddsHistory,
	shiftDay,
} from "../src/server/forecast-history";
import * as schema from "../src/server/db/schema";
import { parseDecided } from "../src/server/polymarket";

const flat = (first: string, days: number, odds: number) =>
	[first, ...Array<number>(days).fill(odds)] as [string, ...number[]];

const history = oddsHistory(
	{
		shipped: {
			"2026-10-31": flat("2026-09-01", 50, 0.5),
			"2026-11-30": flat("2026-09-01", 50, 0.9),
		},
		waiting: { "2026-10-31": flat("2026-09-01", 60, 0.7) },
		vague: { "2026-11-30": flat("2026-09-01", 50, 0.3) },
	},
	[
		{
			day: "2027-01-01",
			url: "https://polymarket.com/event/waiting",
			odds: [{ key: "2027-01-31", rawProbability: 0.2 }],
		},
	],
);
const base = { name: "Shipped", lab: "openai" };
const shipped: DecidedMarket = {
	...base,
	slug: "shipped",
	released: "2026-10-20",
	outcomes: [
		{ deadline: "2026-10-31", happened: true },
		{ deadline: "2026-11-30", happened: true },
	],
};
const waiting: DecidedMarket = {
	...base,
	name: "Waiting",
	slug: "waiting",
	released: null,
	outcomes: [{ deadline: "2026-10-31", happened: false }],
};
const vague: DecidedMarket = {
	...base,
	name: "Vague",
	slug: "vague",
	released: "2026-10-20",
	outcomes: [{ deadline: "2026-11-30", happened: true }],
};

test("odds of a day come from the file, then from Rai's records", () => {
	assert.deepEqual(history("waiting", "2026-10-01"), [
		{ key: "2026-10-31", rawProbability: 0.7 },
	]);
	assert.equal(history("waiting", "2026-08-31").length, 0);
	// A missed day uses the last record, but not one that is too old.
	assert.equal(history("waiting", "2027-01-03")[0]?.rawProbability, 0.2);
	assert.equal(history("waiting", "2027-01-04").length, 0);
	assert.equal(shiftDay("2027-01-01", -1), "2026-12-31");
});

test("dates are scored from the odds before the release", () => {
	const before = releaseOn(history, shipped, "2026-10-13");
	assert.equal(before?.median, "2026-10-31");

	const scored = scoreDates([shipped, waiting, vague, shipped], history, [7]);
	assert.deepEqual(
		scored.map(({ name, forecasts }) => [name, forecasts[0]?.error]),
		[
			["Shipped", 11],
			["Vague", null],
		],
	);
	assert.equal(scored[0]?.forecasts[0]?.inside, false);
	// With no date by November 30, Vague was off by at least 41 days.
	assert.deepEqual(summarizeDates(scored, 0), {
		count: 2,
		miss: 26,
		inside: 0,
		late: 2,
	});

	const dots = placeMisses(scored, 0);
	assert.ok(dots.every(({ x }) => x > 0 && x < 100));
});

test("odds count models that never shipped, and wait for each deadline", () => {
	const all = [shipped, waiting, vague];
	const november = scoreOdds(all, history, 30, "2026-11-15");
	// Only October 31 has passed, though the release settled November too.
	assert.equal(november.count, 2);
	assert.equal(november.happened, 0.5);
	assert.deepEqual(
		november.bands.map(({ count, happened }) => [count, happened]),
		[
			[0, 0],
			[0, 0],
			[1, 1],
			[1, 0],
			[0, 0],
		],
	);
	// By October 31 the model was out, so that day's odds were no forecast.
	assert.equal(scoreOdds([shipped], history, 30, "2027-01-01").count, 1);
});

test("decided deadlines are read from an event that is still open", () => {
	const market = (month: string, prices: string, closed = true) => ({
		question: `Next Opus Model released by ${month}, 2026?`,
		outcomes: '["Yes","No"]',
		outcomePrices: prices,
		closed,
		closedTime: "2026-12-02 03:00:00+00",
	});
	const event = {
		title: "Next Opus Model (9+) released by...?",
		slug: "next-opus",
		tags: [{ slug: "anthropic" }],
		markets: [
			market("October 31", '["0","1"]'),
			market("December 31", '["0.4","0.6"]', false),
		],
	};
	assert.deepEqual(parseDecided(event), {
		slug: "next-opus",
		name: "Opus 9+",
		lab: "anthropic",
		released: null,
		outcomes: [{ deadline: "2026-10-31", happened: false }],
	});
	event.markets[1] = market("December 31", '["1","0"]');
	assert.equal(parseDecided(event)?.released, "2026-12-01");
	assert.equal(parseDecided({ ...event, title: "Other" }), null);
});

test("accuracy reads every recorded day, and other pages only recent ones", async () => {
	const db = drizzle(createClient({ url: ":memory:" }), { schema });
	const now = new Date("2027-09-01T12:00:00Z");
	const read = async (all: boolean) =>
		(await getReleaseOdds({ all }, now, db))("old", "2027-01-01").length;
	// The first daily job creates the table.
	assert.equal(await read(true), 0);

	await migrate(db, {
		migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
	});
	await db.insert(schema.releaseForecasts).values({
		id: "old",
		day: "2027-01-01",
		observedAt: now,
		lab: "openai",
		name: "Old",
		url: "https://polymarket.com/event/old",
		odds: [
			{
				deadline: "2027-02-28",
				rawProbability: 0.5,
				bid: null,
				ask: null,
				volume: null,
			},
		],
	});
	assert.equal(await read(true), 1);
	assert.equal(await read(false), 0);
});

test("the note says which way the odds were wrong, once there is enough", () => {
	const lean = (odds: number, happened: number, count = 100) =>
		oddsLean({ odds, happened, count });
	assert.equal(lean(0.46, 0.31), "later");
	assert.equal(lean(0.4, 0.5), "sooner");
	assert.equal(lean(0.42, 0.4), "neither");
	assert.equal(lean(0.46, 0.31, 19), null);
	assert.equal(lean(Number.NaN, Number.NaN, 0), null);
});
