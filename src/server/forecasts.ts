import { max, sql } from "drizzle-orm";
import { getDatabase } from "@/server/db";
import { gpuForecasts, releaseForecasts } from "@/server/db/schema";
import {
	estimateGpuPrice,
	monthEnd,
	type GpuMarket,
} from "@/server/gpu-prices";
import { easternDay } from "@/server/history";
import { estimateRelease, type ReleaseMarket } from "@/server/releases";
import tables from "../../drizzle/0002_forecasts.sql" with { type: "text" };

/** First US Eastern day on which the snapshot job saved forecasts. */
export const forecastsSince = "2027-01-01";

/**
 * Creates the forecast tables if they are missing, so that they need no manual
 * step. Every statement of this migration can run again without effect.
 */
export async function createForecastTables(db = getDatabase()) {
	for (const statement of tables.split("--> statement-breakpoint")) {
		await db.run(sql.raw(statement));
	}
}

/**
 * Saves the day's expected release dates and the odds behind them. A second run
 * on the same day only adds what the first one missed.
 */
export async function recordReleases(
	markets: ReleaseMarket[],
	observedAt = new Date(),
	db = getDatabase(),
) {
	const day = easternDay.format(observedAt);
	const rows = markets.flatMap((market) => {
		const release = estimateRelease(market, observedAt);
		if (!release) return [];
		const { lab, name, url, early, median, late } = release;
		return {
			id: `${day}:${url}`,
			day,
			observedAt,
			lab,
			name,
			url,
			early,
			median,
			late,
			odds: market.contracts,
		};
	});
	if (rows.length === 0) throw new Error("No release markets were available.");
	const saved = await db
		.insert(releaseForecasts)
		.values(rows)
		.onConflictDoNothing()
		.returning({ id: releaseForecasts.id });
	return saved.length;
}

/** Saves the day's expected GPU prices for every month that has not ended. */
export async function recordGpuPrices(
	markets: GpuMarket[],
	observedAt = new Date(),
	db = getDatabase(),
) {
	const day = easternDay.format(observedAt);
	const rows = markets.flatMap((market) => {
		const price = estimateGpuPrice(market);
		if (!price || monthEnd(market.month) <= +observedAt) return [];
		return {
			...price,
			id: `${day}:${price.url}`,
			day,
			observedAt,
			odds: market.contracts,
		};
	});
	if (rows.length === 0) throw new Error("No GPU markets were available.");
	const saved = await db
		.insert(gpuForecasts)
		.values(rows)
		.onConflictDoNothing()
		.returning({ id: gpuForecasts.id });
	return saved.length;
}

/** Lists what the latest snapshot should have saved but did not. */
export async function missingForecasts(latestRun: Date, db = getDatabase()) {
	const day = easternDay.format(latestRun);
	if (day < forecastsSince) return [];
	const sources = [
		["release dates", releaseForecasts],
		["GPU prices", gpuForecasts],
	] as const;
	const missing = await Promise.all(
		sources.map(async ([name, table]) => {
			const rows = await db
				.select({ day: max(table.day) })
				.from(table)
				.catch(() => []);
			const last = rows[0]?.day;
			return last && last >= day
				? null
				: `The latest snapshot did not save any ${name}.`;
		}),
	);
	return missing.filter((problem) => problem != null);
}
