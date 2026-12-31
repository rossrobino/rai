import {
	compareReleases,
	estimateRelease,
	releaseDeadline,
	type ReleaseContract,
} from "@/server/releases";

/** One company's odds of going public by a deadline. */
export interface IpoContract extends ReleaseContract {
	slug: string;
	name: string;
	url: string;
}

/** Polymarket files some companies under two names. */
const aliases: Record<string, string> = { kimi: "moonshot-ai" };

export function ipoSlug(slug: string) {
	return aliases[slug] ?? slug;
}

/** "Will OpenAI IPO by June 30 2027?" gives the company and the deadline. */
export function ipoQuestion(question: string) {
	const match = /^(?:Will )?(.+?) IPO (?:by|before (\d{4})\?$)/.exec(
		question.trim(),
	);
	if (!match?.[1]) return null;
	const deadline = match[2]
		? `${Number(match[2]) - 1}-12-31`
		: releaseDeadline(question);
	return deadline ? { name: match[1], deadline } : null;
}

/**
 * Finds when each company may go public, with the method for release dates. A
 * company with a single deadline gets its odds but no date, because one number
 * says little about when within a year or more.
 */
export function estimateIpos(contracts: IpoContract[], now = new Date()) {
	return [...Map.groupBy(contracts, ({ slug }) => slug)]
		.flatMap(([slug, all]) => {
			// The list of companies can repeat a deadline of a company's own event.
			const own = all
				.toSorted((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
				.filter(
					({ deadline }, i, sorted) =>
						sorted.findIndex((other) => other.deadline === deadline) === i,
				);
			const first = all[0];
			if (!first) return [];
			const estimate = estimateRelease(
				{ name: first.name, lab: slug, url: first.url, contracts: own },
				now,
			);
			if (!estimate) return [];
			const dated = estimate.contracts.length > 1;
			return {
				...estimate,
				slug,
				early: dated ? estimate.early : null,
				median: dated ? estimate.median : null,
				late: dated ? estimate.late : null,
			};
		})
		.sort(
			(a, b) =>
				(a.median || b.median ? compareReleases(a, b) : 0) ||
				b.lastProbability - a.lastProbability,
		);
}

export type Ipo = ReturnType<typeof estimateIpos>[number];
