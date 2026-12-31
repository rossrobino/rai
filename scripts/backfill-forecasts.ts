/**
 * Writes the daily odds of every AI release and GPU price market up to the day
 * before Rai began to record them itself (`forecastsSince`). It has already
 * been run and settled prices do not change, so it is only kept as a record.
 *
 * Usage: bun scripts/backfill-forecasts.ts
 */
import type { Backfill } from "@/server/forecast-history";
import { gpuPrice, gpuTitle } from "@/server/gpu-prices";
import { releaseDeadline } from "@/server/releases";

const since = "2026-04-01";
const until = "2026-12-31";
const day = 86_400;
/** The hour of the daily job in UTC, so both sources describe the same time. */
const noon = (date: string) => Date.parse(`${date}T12:00:00Z`) / 1000;

type Event = { slug: string; title: string; markets: Market[] };
type Market = {
	question: string;
	clobTokenIds?: string;
	closed?: boolean;
	closedTime?: string;
};

async function get(url: string) {
	for (let attempt = 1; ; attempt += 1) {
		const response = await fetch(url).catch(() => null);
		if (response?.ok) return response.json();
		if (attempt === 4) throw new Error(`${response?.status} from ${url}`);
		await Bun.sleep(attempt * 5_000);
	}
}

async function events(tag: string) {
	const found: Event[] = [];
	for (const closed of [true, false]) {
		for (let offset = 0; ; offset += 100) {
			const page = (await get(
				`https://gamma-api.polymarket.com/events?tag_slug=${tag}&closed=${closed}&limit=100&offset=${offset}`,
			)) as Event[];
			found.push(...page);
			if (page.length < 100) break;
		}
	}
	return found;
}

type Series = { group: Backfill["releases"]; slug: string; key: string };
const backfill: Backfill = { releases: {}, gpus: {} };
const jobs: (Series & { market: Market })[] = [];
for (const event of await events("ai-releases")) {
	if (!/\breleased by\b/i.test(event.title)) continue;
	for (const market of event.markets) {
		const key = releaseDeadline(market.question);
		if (!key || key < since) continue;
		jobs.push({ group: backfill.releases, slug: event.slug, key, market });
	}
}
for (const event of await events("ornn")) {
	if (!gpuTitle(event.title)) continue;
	for (const market of event.markets) {
		const key = String(gpuPrice(market.question) ?? "");
		if (key) jobs.push({ group: backfill.gpus, slug: event.slug, key, market });
	}
}
console.log(`${jobs.length} markets`);

type Point = { timestamp: number; price: number };

// Polymarket allows 200 requests for price history in 10 seconds.
let requests = 0;
async function prices(token: string, range: string) {
	await Bun.sleep((requests++ / 150) * 10_000 - performance.now());
	const { data } = (await get(
		`https://data-api.polymarket.com/v2/prices-history?token_id=${token}&${range}`,
	)) as { data: Point[] };
	return data;
}

await Promise.all(
	jobs.map(async ({ group, slug, key, market }) => {
		const token = JSON.parse(market.clobTokenIds ?? "[]")[0];
		if (!token) return;
		// The 12-hour series is the only complete one, but lacks the latest day.
		const [history, latest] = await Promise.all([
			prices(token, "interval=max&bucket_seconds=43200"),
			market.closed ? [] : prices(token, "interval=1d&bucket_seconds=3600"),
		]);
		const data = [...history, ...latest].sort(
			(a, b) => a.timestamp - b.timestamp,
		);
		// Polymarket writes "2026-12-11 21:06:38.14407+00".
		const closed = market.closedTime
			? Date.parse(`${market.closedTime.slice(0, 19).replace(" ", "T")}Z`) /
				1000
			: Infinity;
		const odds: (number | null)[] = [];
		let first = "";
		for (let time = noon(since); time <= noon(until); time += day) {
			if (time >= closed) break;
			const point = data.findLast(({ timestamp }) => timestamp <= time);
			const recent = point && time - point.timestamp <= 3 * day;
			if (!first && !recent) continue;
			first ||= new Date(time * 1000).toISOString().slice(0, 10);
			odds.push(recent ? Math.round(point.price * 1000) / 1000 : null);
		}
		if (first) (group[slug] ??= {})[key] = [first, ...odds];
	}),
);

const sorted = (group: Backfill["releases"]) =>
	Object.fromEntries(
		Object.entries(group)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([slug, series]) => [
				slug,
				Object.fromEntries(
					Object.entries(series).sort(([a], [b]) =>
						a.localeCompare(b, "en", { numeric: true }),
					),
				),
			]),
	);
const file = new URL("../src/server/forecast-backfill.json", import.meta.url);
await Bun.write(
	file,
	`${JSON.stringify({ releases: sorted(backfill.releases), gpus: sorted(backfill.gpus) })}\n`,
);
