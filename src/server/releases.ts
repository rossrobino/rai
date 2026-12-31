import { monotone } from "@/server/model";

/**
 * Labs, matched to events by Polymarket tag. `main` names the lab's numbered
 * line, and `families` its other lines of models in display order. A model
 * from a new line gets a line of its own, named after the model.
 */
export const labs = [
	{
		slug: "anthropic",
		name: "Anthropic",
		tags: ["anthropic"],
		main: "Claude",
		families: ["Fable", "Mythos", "Opus", "Sonnet", "Haiku"],
	},
	{
		slug: "openai",
		name: "OpenAI",
		tags: ["openai"],
		main: "GPT",
		families: ["Astra", "Sol", "Terra", "Luna", "Image"],
	},
	{
		slug: "google",
		name: "Google",
		tags: ["google"],
		main: "Gemini",
		// Flash-Lite comes before Flash so that its models match it first.
		families: [
			"Pro",
			"Flash-Lite",
			"Flash",
			"Argon",
			"Carbon",
			"Hydrogen",
			"Neon",
			"Helium",
			"Decision",
			"Lyria",
		],
	},
	{
		slug: "spacexai",
		name: "SpaceXAI",
		tags: ["xai", "grok"],
		main: "Grok",
		families: [],
	},
	{
		slug: "meta",
		name: "Meta",
		tags: ["meta"],
		main: "Muse",
		families: ["Wonder", "Spark"],
	},
	{
		slug: "deepseek",
		name: "DeepSeek",
		tags: ["deepseek"],
		main: "DeepSeek",
		families: ["Pro", "Flash"],
	},
	{
		slug: "alibaba",
		name: "Alibaba",
		tags: ["alibaba"],
		main: "Qwen",
		families: ["Max", "Plus", "Flash"],
	},
	{
		slug: "moonshot",
		name: "Moonshot AI",
		tags: ["moonshot"],
		main: "Kimi",
		families: ["Pro", "Flash"],
	},
	{
		slug: "zai",
		name: "Z.ai",
		tags: ["zptai"],
		main: "GLM",
		families: ["Flash"],
	},
	{
		slug: "mistral",
		name: "Mistral",
		tags: ["mistral"],
		main: "Mistral",
		families: ["Large", "Medium", "Small"],
	},
	{
		slug: "microsoft",
		name: "Microsoft",
		tags: ["microsoft"],
		main: "MAI",
		families: [],
	},
	{
		slug: "amazon",
		name: "Amazon",
		tags: ["amazon"],
		main: "Ergo",
		families: ["Nova"],
	},
	{
		slug: "ssi",
		name: "SSI",
		tags: ["safe-superintelligence"],
		main: "SSI",
		families: [],
	},
];

export type Lab = (typeof labs)[number];

export interface ReleaseContract {
	/** Calendar date (US Eastern) by which the model must be released. */
	deadline: string;
	rawProbability: number;
	bid: number | null;
	ask: number | null;
	volume: number | null;
}

export interface ReleaseMarket {
	name: string;
	lab: string;
	url: string;
	contracts: ReleaseContract[];
	/** Whether a deadline is open that nobody has priced yet. */
	waiting?: boolean;
}

export type Release = NonNullable<ReturnType<typeof estimateRelease>>;

/** "Next Fable Model (5.3+) released by...?" becomes "Fable 5.3+". */
export function releaseName(title: string) {
	const name = title
		.replace(/\s+(?:released|made available) (?:by|on).*$/i, "")
		.replace(/\s+model(?=\s*\()/i, "")
		.replace(/^next\s+(.*?)(?:\s+model)?$/i, "$1")
		.replace(/[()]/g, "")
		.trim();
	return name.charAt(0).toLocaleUpperCase("en-US") + name.slice(1);
}

/**
 * Reads the deadline from a "... by January 31, 2027?" or "... before 2028?"
 * question. The market's own end date is not used because it can differ from
 * the date in its rules.
 */
export function releaseDeadline(question: string) {
	const year = /\bbefore (\d{4})\?$/.exec(question.trim())?.[1];
	if (year) return `${Number(year) - 1}-12-31`;
	const match = /\bby ([A-Z][a-z]+ \d{1,2},? \d{4})\?$/.exec(question.trim());
	const date = new Date(`${match?.[1]} UTC`);
	return Number.isFinite(date.getTime())
		? date.toISOString().slice(0, 10)
		: null;
}

export interface PastRelease {
	name: string;
	lab: string;
	/** Calendar date (US Eastern) of the release. */
	date: string;
}

/**
 * Reads releases that a market's rules mention with their dates, such as
 * "GPT-6.2 Astra (released November 17, 2026)".
 */
export function releaseNotes(rules: string) {
	const notes =
		/((?:[A-Z][\w.-]*)(?: (?:[A-Z]|\d)[\w.-]*)*) \(released (?:in public preview )?(?:on )?([A-Z][a-z]+ \d{1,2}, \d{4})\)/g;
	return [...rules.matchAll(notes)].flatMap(([, name, day]) => {
		const date = new Date(`${day} UTC`);
		return name && Number.isFinite(date.getTime())
			? { name, date: date.toISOString().slice(0, 10) }
			: [];
	});
}

/** Words that name a lab or its main line, so they do not tell models apart. */
const shared = new Set([
	...labs.flatMap(({ slug, main }) => [slug, main.toLowerCase()]),
	"class",
	"general",
	"model",
	"new",
	"next",
	"public",
	"purpose",
]);

/** Words for a version of a model, not a line of its own. */
const variants = new Set([
	"code",
	"codex",
	"highspeed",
	"instant",
	"mini",
	"nano",
	"preview",
	"thinking",
]);

/** Names the line a model belongs to, such as Opus or Astra. */
export function releaseFamily(name: string, lab: Lab) {
	const lower = name.toLowerCase();
	const known = lab.families.find((family) =>
		new RegExp(`\\b${family.toLowerCase()}\\b`).test(lower),
	);
	if (known) return known;
	const word = [...distinctWords(name)].find((word) => !variants.has(word));
	return word ? word.charAt(0).toUpperCase() + word.slice(1) : lab.main;
}

/** The version in a model's name, such as "5.6" or "5.7+". */
export function releaseVersion(name: string) {
	return name.match(/\d+(?:\.\d+)*\+?/)?.[0] ?? "";
}

export function distinctWords(name: string) {
	return new Set(
		(name.toLocaleLowerCase("en-US").match(/[a-z]{3,}/g) ?? []).filter(
			(word) => !shared.has(word),
		),
	);
}

/** Whether two names a few days apart can only mean the same model. */
export function sameRelease(a: PastRelease, b: PastRelease, days: number) {
	if (a.lab !== b.lab) return false;
	const apart = Math.abs(endOfDay(a.date) - endOfDay(b.date)) / 86_400_000;
	if (apart > days) return false;
	const words = distinctWords(a.name);
	const others = distinctWords(b.name);
	// "GPT-6" and "GPT-6 Astra" are one release.
	return words.size === 0 || [...words].some((word) => others.has(word));
}

/**
 * Lists each release once, latest first. Several sources can report the same
 * one under different names, so earlier sources in the list win. Within a
 * source, put the more specific names first. Known releases are kept as they
 * are, and markets can confirm those a few days late or under a code name.
 */
export function mergeReleases(found: PastRelease[], known: PastRelease[] = []) {
	const merged: PastRelease[] = [];
	for (const release of found) {
		const listed =
			known.some(
				(other) =>
					sameRelease(release, other, 3) ||
					(release.lab === other.lab && release.date === other.date),
			) || merged.some((other) => sameRelease(release, other, 1));
		if (!listed) merged.push(release);
	}
	return [...known, ...merged].sort(
		(a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name),
	);
}

function endOfDay(date: string) {
	return new Date(`${date}T23:59:00Z`).getTime();
}

/**
 * Converts "released by" contracts into a release-date distribution. Dates are
 * null when the contracts do not reach that probability by the last deadline.
 * Returns null when every deadline has passed.
 */
export function estimateRelease(
	market: ReleaseMarket,
	calculatedAt = new Date(),
) {
	const now = calculatedAt.getTime();
	const open = market.contracts
		.filter((contract) => endOfDay(contract.deadline) > now)
		.sort((a, b) => a.deadline.localeCompare(b.deadline));
	const last = open.at(-1);
	if (!last) return null;

	// A later deadline can never be less likely, so the fit is non-decreasing.
	const fitted = monotone(
		open.map((contract) => contract.rawProbability).reverse(),
	).reverse();
	const contracts = open.map((contract, i) => ({
		...contract,
		probability: fitted[i] ?? contract.rawProbability,
	}));

	const dateAt = (probability: number) => {
		let previous = { time: now, probability: 0 };
		for (const contract of contracts) {
			const time = endOfDay(contract.deadline);
			if (contract.probability >= probability) {
				const share =
					(probability - previous.probability) /
					(contract.probability - previous.probability);
				return new Date(previous.time + share * (time - previous.time))
					.toISOString()
					.slice(0, 10);
			}
			previous = { time, probability: contract.probability };
		}
		return null;
	};

	return {
		...market,
		contracts,
		early: dateAt(0.25),
		median: dateAt(0.5),
		late: dateAt(0.75),
		lastDeadline: last.deadline,
		lastProbability: contracts.at(-1)?.probability ?? 0,
		volume: contracts.reduce((sum, { volume }) => sum + (volume ?? 0), 0),
	};
}

/** Earliest expected date first, then undated releases by last deadline. */
export function compareReleases(a: Release, b: Release) {
	if (a.median && b.median) return a.median.localeCompare(b.median);
	if (a.median || b.median) return a.median ? -1 : 1;
	return (
		a.lastDeadline.localeCompare(b.lastDeadline) ||
		b.lastProbability - a.lastProbability
	);
}
