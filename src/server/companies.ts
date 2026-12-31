import {
	getRecordedCompanies,
	methodRevision,
	type RecordedCompany,
} from "@/server/history";
import {
	discoverCompanies,
	type DiscoveredCompany,
	type MarketEvent,
} from "@/server/polymarket";

type Weights = { family: string; familyWeight: number; weight: number };

const shared: Weights = {
	family: "prediction-market",
	familyWeight: 1,
	weight: 1,
};

export type TargetMethod = Weights & {
	id: "valuation-targets";
	method: "prediction-market-valuation-thresholds";
	data: { provider: "polymarket"; events: MarketEvent[] };
};

export type IpoMethod = Weights & {
	id: "ipo-ladder";
	method: "prediction-market-ipo";
	/** Annual rate used to convert a future IPO value to today. */
	discountRate: number;
	data: { provider: "polymarket"; events: [MarketEvent] };
};

export type CompanyMethod = TargetMethod | IpoMethod;

export type Company = {
	id: string;
	slug: string;
	name: string;
	code: string;
	sector: string;
	description: string;
	/** Empty while the company has no usable market. */
	methods: CompanyMethod[];
	/** Latest recorded estimate, shown when no live one is available. */
	last?: RecordedCompany;
};

export type ArchivedCompany = Pick<
	Company,
	"id" | "slug" | "name" | "sector" | "description"
> & { reason: string };

/** How long a company stays on the board after its last recorded estimate. */
export const graceDays = 14;

/**
 * Optional details for a company. Companies are discovered from open markets,
 * so one without an entry here still appears, with generic text.
 */
const profiles: Record<
	string,
	{ name?: string; sector: string; reason?: string; description?: string }
> = {
	anduril: { sector: "Defense technology" },
	anthropic: {
		sector: "Artificial intelligence",
		reason: "Now public",
		description:
			"Anthropic began trading on Nasdaq as ANT on November 19, 2026, so its value is now set by the stock market. Rai estimates recorded after that date did not reflect the listing.",
	},
	bytedance: { name: "ByteDance", sector: "Consumer internet" },
	canva: { sector: "Design software" },
	databricks: { sector: "Data and artificial intelligence" },
	discord: { sector: "Consumer technology" },
	"epic-games": { sector: "Interactive entertainment" },
	glean: { sector: "Enterprise software" },
	kraken: { sector: "Cryptocurrency" },
	lambda: { sector: "Cloud computing" },
	neuralink: { sector: "Neurotechnology" },
	openai: { name: "OpenAI", sector: "Artificial intelligence" },
	oura: {
		sector: "Health technology",
		reason: "No valuation market",
		description:
			"Oura’s only valuation market covered an IPO in 2026, which did not happen. Rai will not estimate its value without a current market.",
	},
	perplexity: { sector: "Artificial intelligence" },
	revolut: { sector: "Financial technology" },
	strava: { sector: "Fitness technology" },
	stripe: { sector: "Financial technology" },
};

/** Reads "epic-games" as "Epic Games" when no profile gives the name. */
function displayName(slug: string) {
	return (
		profiles[slug]?.name ??
		slug
			.split("-")
			.map((word) => word.charAt(0).toLocaleUpperCase("en-US") + word.slice(1))
			.join(" ")
	);
}

function describe(name: string, methods: CompanyMethod[]) {
	const targets = methods.some(({ id }) => id === "valuation-targets");
	const ladder = methods.some(({ id }) => id === "ipo-ladder");
	if (targets && ladder) {
		return `This estimate combines Polymarket markets about how far the valuation of ${name} may rise or fall and what it may be worth after an IPO.`;
	}
	if (targets) {
		return `This estimate uses Polymarket markets on how far the valuation of ${name} may rise or fall.`;
	}
	if (ladder) {
		return `This estimate uses only Polymarket odds for what ${name} may be worth after an IPO. No market tracks its value as a private company, so confidence is lower.`;
	}
	return `${name} has no usable market right now. Rai shows its last estimate for up to ${graceDays} days.`;
}

function toCompany(
	{ slug, name, targets, ladder }: DiscoveredCompany,
	last?: RecordedCompany,
): Company {
	const methods: CompanyMethod[] = [];
	if (targets.length > 0) {
		methods.push({
			id: "valuation-targets",
			method: "prediction-market-valuation-thresholds",
			...shared,
			data: { provider: "polymarket", events: targets },
		});
	}
	if (ladder) {
		methods.push({
			id: "ipo-ladder",
			method: "prediction-market-ipo",
			...shared,
			discountRate: 0.1,
			data: { provider: "polymarket", events: [ladder] },
		});
	}
	return {
		id: slug,
		slug,
		name,
		code: name.toLocaleUpperCase("en-US"),
		sector: profiles[slug]?.sector ?? "Private company",
		description: describe(name, methods),
		methods,
		last,
	};
}

/**
 * Sorts every company Rai knows into those on the board and those it has
 * stopped estimating.
 */
export function buildCatalog(
	found: Pick<
		Awaited<ReturnType<typeof discoverCompanies>>,
		"companies" | "listed"
	>,
	recorded: RecordedCompany[],
	now = new Date(),
) {
	const history = new Map(recorded.map((company) => [company.slug, company]));
	const recent = (company?: RecordedCompany) =>
		company &&
		company.bucket >= methodRevision &&
		now.getTime() - new Date(company.observedAt).getTime() <=
			graceDays * 86_400_000
			? company
			: undefined;
	const retired = (slug: string) =>
		found.listed.has(slug) || profiles[slug]?.reason != null;

	const live = found.companies
		.filter(({ slug }) => !retired(slug))
		.map((company) => toCompany(company, recent(history.get(company.slug))));
	const paused = recorded
		.filter(
			(company) =>
				recent(company) &&
				!retired(company.slug) &&
				!live.some(({ slug }) => slug === company.slug),
		)
		.map((company) =>
			toCompany(
				{ slug: company.slug, name: displayName(company.slug), targets: [] },
				company,
			),
		);
	// The last recorded value sets the order, so cards can load independently.
	const companies = [...live, ...paused].sort(
		(a, b) =>
			(history.get(b.slug)?.value ?? 0) - (history.get(a.slug)?.value ?? 0),
	);

	const archived = recorded
		.filter(({ slug }) => companies.every((company) => company.slug !== slug))
		.map(({ slug }): ArchivedCompany => {
			const name = displayName(slug);
			const profile = profiles[slug];
			const listed = found.listed.has(slug);
			return {
				id: slug,
				slug,
				name,
				sector: profile?.sector ?? "Private company",
				reason:
					profile?.reason ?? (listed ? "Now public" : "No valuation market"),
				description:
					profile?.description ??
					(listed
						? `${name} is now public, so its value is set by the stock market. Rai keeps the estimates it recorded before.`
						: `${name} has no open valuation market. Rai will not estimate its value without one, and keeps the estimates it recorded before.`),
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));

	return { companies, archived };
}

/**
 * Finds the companies Rai covers today and anything that needs attention.
 * `incomplete` is set when a source could not be read this time.
 */
export async function getCatalog(now = new Date()) {
	const problems: string[] = [];
	let incomplete = false;
	const [found, recorded] = await Promise.all([
		discoverCompanies(now).catch(() => {
			incomplete = true;
			problems.push(
				"Polymarket’s list of valuation markets could not be read.",
			);
			return { companies: [], listed: new Set<string>(), unrecognized: [] };
		}),
		getRecordedCompanies().catch(() => {
			incomplete = true;
			problems.push("The recorded valuation history could not be read.");
			return [];
		}),
	]);
	problems.push(
		...found.unrecognized.map(
			(title) => `This market no longer matches the expected format: ${title}`,
		),
	);
	const catalog = buildCatalog(found, recorded, now);
	if (catalog.companies.length === 0) {
		throw new Error("No companies are available.");
	}
	return { ...catalog, problems, incomplete };
}

export type Catalog = Awaited<ReturnType<typeof getCatalog>>;

export function getCompany(catalog: Catalog, slug: string) {
	return catalog.companies.find((company) => company.slug === slug);
}

export function getArchivedCompany(catalog: Catalog, slug: string) {
	return catalog.archived.find((company) => company.slug === slug);
}

export function getCompanyMethod(company: Company, id: string) {
	return company.methods.find((method) => method.id === id);
}
