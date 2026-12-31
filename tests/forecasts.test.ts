import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "bun:test";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "../src/server/db/schema";
import {
	createForecastTables,
	missingForecasts,
	recordGpuPrices,
	recordReleases,
} from "../src/server/forecasts";

const open = () => drizzle(createClient({ url: ":memory:" }), { schema });

const quote = { bid: 0.4, ask: 0.5, volume: 1_000 };
const release = {
	name: "Fable 6",
	lab: "anthropic",
	url: "https://polymarket.com/event/fable-6",
	contracts: [
		{ ...quote, deadline: "2027-02-28", rawProbability: 0.3 },
		{ ...quote, deadline: "2027-03-31", rawProbability: 0.6 },
	],
};
const gpu = (month: string) => ({
	chip: "B200",
	month,
	url: `https://polymarket.com/event/b200-${month}`,
	contracts: [
		{ ...quote, price: 7, rawProbability: 0.6 },
		{ ...quote, price: 8, rawProbability: 0.4 },
		{ ...quote, price: 9, rawProbability: 0.3 },
	],
});

test("the tables can be created before or after the migrations", async () => {
	const db = open();
	const migrationsFolder = fileURLToPath(
		new URL("../drizzle", import.meta.url),
	);
	await createForecastTables(db);
	await createForecastTables(db);
	await migrate(db, { migrationsFolder });
	await createForecastTables(db);
	assert.equal((await db.select().from(schema.gpuForecasts)).length, 0);
});

test("forecasts are saved once a day with their odds", async () => {
	const db = open();
	await createForecastTables(db);
	const morning = new Date("2027-01-05T12:00:00Z");
	const evening = new Date("2027-01-06T02:00:00Z");
	const next = new Date("2027-01-06T12:00:00Z");

	assert.equal(await recordReleases([release], morning, db), 1);
	assert.equal(await recordReleases([release], evening, db), 0);
	assert.equal(await recordReleases([release], next, db), 1);
	const [saved] = await db.select().from(schema.releaseForecasts);
	assert.equal(saved?.day, "2027-01-05");
	assert.match(saved?.median ?? "", /^2027-03-/);
	assert.equal(saved?.late, null);
	assert.deepEqual(saved?.odds, release.contracts);

	// The month that has ended is a result, not a forecast.
	const markets = [gpu("2026-12"), gpu("2027-01"), gpu("2027-06")];
	assert.equal(await recordGpuPrices(markets.slice(0, 2), morning, db), 1);
	assert.equal(await recordGpuPrices(markets, evening, db), 1);
	const prices = await db.select().from(schema.gpuForecasts);
	assert.deepEqual(
		prices.map(({ month, median }) => [month, median.toFixed(2)]),
		[
			["2027-01", "7.50"],
			["2027-06", "7.50"],
		],
	);
});

test("a day without forecasts is reported", async () => {
	const db = open();
	const run = new Date("2027-01-05T12:00:00Z");
	assert.deepEqual(
		await missingForecasts(new Date("2026-12-31T12:00:00Z"), db),
		[],
	);
	assert.equal((await missingForecasts(run, db)).length, 2);

	await createForecastTables(db);
	await assert.rejects(recordReleases([], run, db));
	await recordReleases([release], run, db);
	assert.deepEqual(await missingForecasts(run, db), [
		"The latest snapshot did not save any GPU prices.",
	]);
	await recordGpuPrices([gpu("2027-06")], run, db);
	assert.deepEqual(await missingForecasts(run, db), []);
	assert.equal(
		(await missingForecasts(new Date("2027-01-06T12:00:00Z"), db)).length,
		2,
	);
});
