import { gte } from "drizzle-orm";
import { getDatabase } from "@/server/db";
import { gpuForecasts, releaseForecasts } from "@/server/db/schema";
import saved from "@/server/forecast-backfill.json" with { type: "text" };

type Kind = "releases" | "gpus";

/**
 * Daily odds by event slug and contract: the first day, then one value for each
 * day. A contract is named by its deadline or its price.
 */
export type Backfill = Record<
	Kind,
	Record<string, Record<string, [first: string, ...(number | null)[]]>>
>;

/** Odds of each contract of an event at about 7 AM Eastern on a day. */
export type OddsHistory = (
	slug: string,
	day: string,
) => Array<{ key: string; rawProbability: number }>;

/** How far back Rai's own records are read. */
const recordedDays = 120;

/** An event's last odds still count for this long if a day was missed. */
const patience = 3;

export function shiftDay(day: string, days: number) {
	const time = Date.parse(`${day}T12:00:00Z`) + days * 86_400_000;
	return new Date(time).toISOString().slice(0, 10);
}

export function eventSlug(url: string) {
	return url.slice(url.lastIndexOf("/") + 1);
}

type Recorded = {
	day: string;
	url: string;
	odds: Array<{ key: string; rawProbability: number }>;
};

/** Combines the odds from before Rai kept records with those records. */
export function oddsHistory(
	backfill: Backfill[Kind],
	recorded: Recorded[],
): OddsHistory {
	const records = new Map(
		recorded.map(({ url, day, odds }) => [`${eventSlug(url)} ${day}`, odds]),
	);
	return (slug, day) => {
		for (let back = 0; back < patience; back += 1) {
			const date = shiftDay(day, -back);
			const record = records.get(`${slug} ${date}`);
			if (record) return record;
			const odds = Object.entries(backfill[slug] ?? {}).flatMap(
				([key, [first, ...values]]) => {
					const i = Math.round(
						(Date.parse(date) - Date.parse(first)) / 86_400_000,
					);
					const rawProbability = values[i];
					return rawProbability == null ? [] : { key, rawProbability };
				},
			);
			if (odds.length > 0) return odds;
		}
		return [];
	};
}

let backfill: Backfill | undefined;

function getBackfill() {
	// Parsed on first use, because most pages do not need it.
	return (backfill ??= JSON.parse(saved as unknown as string) as Backfill);
}

/** The daily job creates the tables, so they do not exist before its first run. */
function notCreated(error: unknown): boolean {
	return (
		error instanceof Error &&
		(/no such table/i.test(error.message) || notCreated(error.cause))
	);
}

async function recent<Row>(rows: Promise<Row[]>) {
	return rows.catch((error): Row[] => {
		if (notCreated(error)) return [];
		throw error;
	});
}

const since = (now: Date) =>
	shiftDay(now.toISOString().slice(0, 10), -recordedDays);

/** Daily odds of every release market, by deadline. */
export async function getReleaseOdds(
	{ all = false } = {},
	now = new Date(),
	db = getDatabase(),
) {
	const rows = await recent(
		db
			.select({
				day: releaseForecasts.day,
				url: releaseForecasts.url,
				odds: releaseForecasts.odds,
			})
			.from(releaseForecasts)
			.where(all ? undefined : gte(releaseForecasts.day, since(now)))
			.execute(),
	);
	return oddsHistory(
		getBackfill().releases,
		rows.map((row) => ({
			...row,
			odds: row.odds.map(({ deadline, rawProbability }) => ({
				key: deadline,
				rawProbability,
			})),
		})),
	);
}

/** Daily odds of every GPU market, by price. */
export async function getGpuOdds(now = new Date(), db = getDatabase()) {
	const rows = await recent(
		db
			.select({
				day: gpuForecasts.day,
				url: gpuForecasts.url,
				odds: gpuForecasts.odds,
			})
			.from(gpuForecasts)
			.where(gte(gpuForecasts.day, since(now)))
			.execute(),
	);
	return oddsHistory(
		getBackfill().gpus,
		rows.map((row) => ({
			...row,
			odds: row.odds.map(({ price, rawProbability }) => ({
				key: String(price),
				rawProbability,
			})),
		})),
	);
}
