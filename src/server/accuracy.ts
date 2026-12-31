import { shiftDay, type OddsHistory } from "@/server/forecast-history";
import { estimateRelease, type PastRelease } from "@/server/releases";

/** A model's release market with at least one deadline that has been decided. */
export interface DecidedMarket {
	slug: string;
	name: string;
	lab: string | null;
	/** Calendar date of the release, or null while the model is not out. */
	released: string | null;
	/** Whether the model was out by each decided deadline. */
	outcomes: Array<{ deadline: string; happened: boolean }>;
}

/** What Rai's method gives for a model from the odds of an earlier day. */
export function releaseOn(
	history: OddsHistory,
	model: { slug: string; name: string; lab: string | null },
	day: string,
) {
	const contracts = history(model.slug, day).map(({ key, rawProbability }) => ({
		deadline: key,
		rawProbability,
		bid: null,
		ask: null,
		volume: null,
	}));
	return estimateRelease(
		{ name: model.name, lab: model.lab ?? "", url: "", contracts },
		new Date(`${day}T12:00:00Z`),
	);
}

const days = (from: string, to: string) =>
	Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export type PastForecast = {
	/** Null when the odds did not reach 50% by the last deadline. */
	expected: string | null;
	lastDeadline: string;
	/** Days from the release to the expected date. Negative is too early. */
	error: number | null;
	/** Whether the release fell inside the likely window. */
	inside: boolean;
};

function forecast(
	history: OddsHistory,
	market: DecidedMarket,
	released: string,
	lead: number,
): PastForecast | null {
	const estimate = releaseOn(history, market, shiftDay(released, -lead));
	if (!estimate) return null;
	const { early, median, late, lastDeadline } = estimate;
	return {
		expected: median,
		lastDeadline,
		error: median ? days(released, median) : null,
		inside:
			early == null
				? released > lastDeadline
				: early <= released && (late == null || released <= late),
	};
}

/**
 * Looks back from each release at the date Rai's method would have given a
 * number of days before. Two markets on one model count once: the older one.
 */
export function scoreDates(
	markets: DecidedMarket[],
	history: OddsHistory,
	leads: number[],
) {
	const scored = markets.flatMap((market) => {
		const { released } = market;
		if (!released) return [];
		const forecasts = leads.map((lead) =>
			forecast(history, market, released, lead),
		);
		return forecasts.some((value) => value != null)
			? { ...market, released, forecasts }
			: [];
	});
	const known = (value: (typeof scored)[number]) =>
		value.forecasts.filter((forecast) => forecast != null).length;
	return [...Map.groupBy(scored, ({ name, released }) => `${name} ${released}`)]
		.map(([, same]) => same.toSorted((a, b) => known(b) - known(a))[0]!)
		.sort(
			(a, b) =>
				b.released.localeCompare(a.released) || a.name.localeCompare(b.name),
		);
}

export type ScoredRelease = ReturnType<typeof scoreDates>[number];

/** The middle miss in days and how often the likely window was right. */
export function summarizeDates(scored: ScoredRelease[], i: number) {
	const forecasts = scored.flatMap(({ released, forecasts }) => {
		const value = forecasts[i];
		return value ? { ...value, released } : [];
	});
	const misses = forecasts
		.flatMap(({ error, released, lastDeadline }) => {
			if (error != null) return Math.abs(error);
			// With no date, the miss was at least the time left to the last deadline.
			return lastDeadline >= released ? days(released, lastDeadline) : [];
		})
		.sort((a, b) => a - b);
	const half = misses.length / 2;
	const middle =
		misses.length % 2 === 1
			? misses[Math.floor(half)]
			: misses.length > 0
				? (misses[half - 1]! + misses[half]!) / 2
				: undefined;
	return {
		count: forecasts.length,
		miss: middle == null ? null : Math.round(middle),
		inside: forecasts.filter(({ inside }) => inside).length,
		late: forecasts.filter(
			({ error, lastDeadline, released }) =>
				(error ?? days(released, lastDeadline)) > 0,
		).length,
	};
}

/**
 * Compares the odds a number of days before every decided deadline with what
 * happened, in five equal bands. It covers models that are still not out, so
 * unlike the dates above it does not depend on knowing when a release came.
 */
export function scoreOdds(
	markets: DecidedMarket[],
	history: OddsHistory,
	lead: number,
	today: string,
) {
	const odds = markets.flatMap((market) =>
		market.outcomes.flatMap(({ deadline, happened }) => {
			const day = shiftDay(deadline, -lead);
			// A release settles its later deadlines at once. Those wait for their
			// day, or releases would be counted before the models still not out.
			if (deadline >= today) return [];
			if (market.released && market.released <= day) return [];
			const contract = releaseOn(history, market, day)?.contracts.find(
				(contract) => contract.deadline === deadline,
			);
			return contract ? { odds: contract.probability, happened } : [];
		}),
	);
	const bands = Array.from({ length: 5 }, (_, i) => {
		const band = odds.filter(
			({ odds }) => Math.min(4, Math.floor(odds * 5 + 1e-9)) === i,
		);
		return {
			from: i * 20,
			to: i * 20 + 20,
			count: band.length,
			odds: band.reduce((sum, { odds }) => sum + odds, 0) / band.length,
			happened: band.filter(({ happened }) => happened).length,
		};
	});
	return {
		count: odds.length,
		odds: odds.reduce((sum, { odds }) => sum + odds, 0) / odds.length,
		happened: odds.filter(({ happened }) => happened).length / odds.length,
		bands,
	};
}

/** Fewer results than this say nothing about a lean. */
const minimumResults = 20;

/**
 * Says whether models have shipped later or sooner than the odds implied, or
 * "neither" when the two are within five points. Null when it is too early.
 */
export function oddsLean({
	count,
	odds,
	happened,
}: Pick<ReturnType<typeof scoreOdds>, "count" | "odds" | "happened">) {
	if (count < minimumResults) return null;
	if (odds - happened > 0.05) return "later";
	if (happened - odds > 0.05) return "sooner";
	return "neither";
}

/** Uses the lab's own name and date for a release that a market reported. */
export function matchRelease(
	release: PastRelease,
	known: PastRelease[],
	same: (a: PastRelease, b: PastRelease, days: number) => boolean,
) {
	return known
		.filter(
			(other) =>
				other.date <= release.date &&
				days(other.date, release.date) <= 3 &&
				same(release, other, 3),
		)
		.sort((a, b) => b.date.localeCompare(a.date))[0];
}
