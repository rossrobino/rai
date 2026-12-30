import { Render, Route, type JSX } from "ovr";
import * as historyScript from "client:script/history";
import polymarket from "@/assets/polymarket-icon.svg?no-inline";
import {
	getArchivedCompany,
	getCatalog,
	getCompany,
	getCompanyMethod,
	graceDays,
	type ArchivedCompany,
	type Catalog,
	type Company,
	type CompanyMethod,
	type IpoMethod,
	type TargetMethod,
} from "@/server/companies";
import { fetchQqq } from "@/server/alpha-vantage";
import {
	calculate,
	calculateThresholds,
	combineValuations,
	formatDate,
	formatDateTime,
	formatMoney,
	formatPercentChange,
	formatProbability,
	type Assumptions,
} from "@/server/model";
import {
	getLatestRun,
	getPreviousValuation,
	getRecordedCompanies,
	getValuationHistory,
	realizedVolatility,
	recordMarketPrices,
	recordValuations,
	sinceRevision,
	type ValuationObservation,
} from "@/server/history";
import { getMethod, methods } from "@/server/methods";
import {
	fetchLadder,
	fetchReleaseMarkets,
	fetchTargets,
} from "@/server/polymarket";
import { getMethodProviders, getProvider } from "@/server/providers";
import {
	estimateRelease,
	groupReleases,
	type Release,
} from "@/server/releases";
import { roadmapItems, type RoadmapItem } from "@/server/roadmap";
import {
	AssumptionList,
	AuditTable,
	BrandMark,
	Caveat,
	Distribution,
	Eyebrow,
	Layout,
	Metric,
} from "@/server/ui";

const ensemble = "current-valuation-ensemble";
const dashboardTransition = "rai-dashboard";
const units = {
	monetaryValues: "millions of USD",
	probabilities: "decimal values from 0 to 1",
};

type Quote = {
	bid: number | null;
	ask: number | null;
	sourceUpdatedAt: string | null;
	fetchedAt: string;
};

function Navigation() {
	return (
		<>
			<home.Anchor class="brand">
				<BrandMark />
				Rai
			</home.Anchor>
			<nav aria-label="Primary navigation">
				<dashboard.Anchor>Dashboard</dashboard.Anchor>
				<releases.Anchor>Releases</releases.Anchor>
				<methodologies.Anchor>Methodology</methodologies.Anchor>
				<roadmap.Anchor>Roadmap</roadmap.Anchor>
			</nav>
		</>
	);
}

function Page(props: {
	title: string;
	description?: string;
	head?: JSX.Element;
	children?: JSX.Element;
}) {
	return <Layout {...props} navigation={<Navigation />} />;
}

function plural(count: number, singular: string, multiple = `${singular}s`) {
	return count === 1 ? singular : multiple;
}

const roadmapStages: Array<{
	id: RoadmapItem["stage"];
	label: string;
	title: string;
	description: string;
}> = [
	{
		id: "foundation",
		label: "01 · Measurement",
		title: "Improve the evidence before increasing complexity.",
		description:
			"These projects test accuracy, preserve historical inputs, and create the basis for empirical method weights.",
	},
	{
		id: "coverage",
		label: "02 · Coverage",
		title: "Add markets without weakening the data standard.",
		description:
			"Coverage includes more eligible companies, additional venues, and evidence that is genuinely independent of Polymarket.",
	},
	{
		id: "instruments",
		label: "03 · Instruments",
		title: "Test whether a model can support a real instrument.",
		description:
			"This is long-term feasibility research. It is not a product announcement, offering, or launch schedule.",
	},
];

const roadmapStatus = {
	underway: "Underway",
	candidate: "Candidate",
	"permission-gated": "Permission-gated",
	concept: "Concept",
};

function expose(headers: Headers) {
	headers.set("Access-Control-Allow-Origin", "*");
}

function board({ companies }: Catalog) {
	return companies.map((config) => ({
		config,
		load: resolveBoard(config, false),
	}));
}

export const home = Route.get("/", async () => {
	const catalog = await getCatalog();
	return (
		<Page
			title="Private-company valuations from market data"
			description="Current private-company valuation estimates derived from public prediction-market probabilities."
		>
			<HomePage catalog={catalog} />
		</Page>
	);
});

function HomePage({ catalog }: { catalog: Catalog }) {
	const { companies } = catalog;
	return (
		<main id="content">
			<section class="hero shell">
				<div class="hero-copy">
					<Eyebrow>
						Rai · private-market research · {companies.length}{" "}
						{plural(companies.length, "company", "companies")}
					</Eyebrow>
					<h1>
						The crowd’s view, <em>priced into a valuation.</em>
					</h1>
					<p class="lede">
						We convert public prediction-market probabilities into transparent,
						probability-weighted estimates.
					</p>
					<div class="hero-actions">
						<dashboard.Anchor
							class="button"
							style={`view-transition-name:${dashboardTransition}`}
						>
							Open the dashboard
						</dashboard.Anchor>
						<home.Anchor class="text-link" hash="method">
							See the method <span aria-hidden="true">↓</span>
						</home.Anchor>
					</div>
				</div>
				<LargestCompanyMarketCard board={board(catalog)} />
			</section>

			<section class="tape" aria-label="Model highlights">
				<div class="shell tape-inner">
					<span>LIVE SOURCES</span>
					<b>POLYMARKET</b>
					<span>·</span>
					<b>
						{companies.length}{" "}
						{plural(companies.length, "COMPANY", "COMPANIES")}
					</b>
					<span>·</span>
					<b>PUBLIC MARKET LINKS</b>
				</div>
			</section>

			<section class="shell section split" id="method">
				<div class="prose">
					<Eyebrow>Method overview</Eyebrow>
					<h2>From market probabilities to a valuation distribution</h2>
					<p>
						Each source contract provides a selected probability. The
						calculation normalizes mutually exclusive outcomes, assigns
						representative values, and, when required, adjusts future values to
						the calculation date.
					</p>
					<methodologies.Anchor class="text-link">
						Browse methodologies <span aria-hidden="true">→</span>
					</methodologies.Anchor>
				</div>
				<nav class="method-index" aria-label="Valuation methodologies">
					{methods.map((method, i) => (
						<methodology.Anchor params={{ method: method.name }}>
							<span>{String(i + 1).padStart(2, "0")}</span>
							<div>
								<strong>{method.content.frontmatter.title}</strong>
								<small>{method.content.frontmatter.description}</small>
							</div>
							<b aria-hidden="true">↗</b>
						</methodology.Anchor>
					))}
				</nav>
			</section>
		</main>
	);
}

async function LargestCompanyMarketCard(props: {
	board: ReturnType<typeof board>;
}) {
	const loaded = await Promise.all(
		props.board.map(async (entry) => ({
			...entry,
			result: await entry.load,
		})),
	);
	const preview = loaded.sort(
		(a, b) =>
			(b.result.value?.estimate.value ?? 0) -
			(a.result.value?.estimate.value ?? 0),
	)[0];
	if (!preview) return null;

	return (
		<div class="home-hero-card">
			<CompanyMarketCard
				config={preview.config}
				load={preview.load}
				daily
				transition={false}
			/>
		</div>
	);
}

export const dashboard = Route.get("/dashboard", async () => {
	const catalog = await getCatalog();
	return (
		<Page
			title="Valuation dashboard"
			description="Polymarket-based company valuation signals, source status, and method coverage."
		>
			<DashboardPage catalog={catalog} />
		</Page>
	);
});

function DashboardPage({ catalog }: { catalog: Catalog }) {
	const { companies, archived } = catalog;
	const assignments = companies.flatMap((config) => config.methods);
	const live = companies.filter((config) => config.methods.length > 0).length;
	const sources = new Set(assignments.map((method) => method.data.provider))
		.size;
	const markets = board(catalog);

	return (
		<main id="content">
			<section class="shell dashboard-hero">
				<div class="prose">
					<Eyebrow>Valuation dashboard</Eyebrow>
					<h1>Company estimates</h1>
					<p>
						Estimates of what private companies may be worth today, derived from
						public prediction-market prices.
					</p>
				</div>
				<dl class="dashboard-stats">
					<div>
						<dt>
							{plural(companies.length, "Company covered", "Companies covered")}
						</dt>
						<dd>{companies.length}</dd>
					</div>
					<div>
						<dt>
							{plural(
								assignments.length,
								"Market-based estimate",
								"Market-based estimates",
							)}
						</dt>
						<dd>{assignments.length}</dd>
					</div>
					<div>
						<dt>{plural(live, "Live company", "Live companies")}</dt>
						<dd>{live}</dd>
					</div>
					<div>
						<dt>{plural(sources, "Data source", "Data sources")}</dt>
						<dd>{sources}</dd>
					</div>
				</dl>
			</section>

			<section class="shell dashboard-board">
				<div class="section-heading">
					<div>
						<Eyebrow>Company coverage</Eyebrow>
						<h2>Current valuations</h2>
					</div>
					<p>
						Each card starts with Rai’s estimate of what the company may be
						worth today. When several methods apply, the range shows where their
						estimates differ—not a confidence interval. The 1D figure compares
						the current estimate with the latest snapshot from an earlier US
						Eastern calendar day. Companies are added and removed as their
						markets open and close.
					</p>
				</div>
				<div
					class="market-board"
					style={`view-transition-name:${dashboardTransition}`}
				>
					{markets.map(({ config, load }) => (
						<CompanyMarketCard config={config} load={load} daily />
					))}
				</div>
				{archived.length > 0 ? (
					<p class="archived-companies">
						No longer estimated:{" "}
						{archived.map((config, i) => (
							<>
								{i > 0 ? ", " : ""}
								<company.Anchor params={{ name: config.slug }}>
									{config.name}
								</company.Anchor>{" "}
								({config.reason.toLocaleLowerCase("en-US")})
							</>
						))}
					</p>
				) : null}
			</section>
		</main>
	);
}

export const releases = Route.get("/releases", () => (
	<Page
		title="AI model release dates"
		description="Expected release dates for the next AI models from Anthropic, OpenAI, Google, SpaceXAI, Meta, and other labs, derived from prediction-market prices."
	>
		<ReleasesPage />
	</Page>
));

function ReleasesPage() {
	return (
		<main id="content">
			<section class="shell dashboard-hero">
				<div class="prose">
					<Eyebrow>AI model releases</Eyebrow>
					<h1>When the next models ship</h1>
					<p>
						Expected release dates for the major AI labs, derived from
						Polymarket contracts on whether each model is public by a deadline.
					</p>
				</div>
			</section>
			<ReleaseBoard />
			<section class="shell section split" id="release-method">
				<div class="prose">
					<Eyebrow>How dates are derived</Eyebrow>
					<h2>From deadlines to a date</h2>
				</div>
				<div class="prose">
					<p>
						Each contract prices the chance that a model is public by a
						deadline. Rai fits those chances so a later deadline is never less
						likely than an earlier one, then draws a straight line between
						deadlines, starting from zero today.
					</p>
					<p>
						The expected date is where that line crosses 50%. The likely window
						runs from 25% to 75%. When the last deadline is still below 50%, Rai
						shows “After” that deadline instead of guessing beyond the market.
					</p>
					<p>
						A “+” means any model in that line with that version or higher
						counts. The linked Polymarket rules define what counts as a release.
						Many of these markets are small, so a single trade can move a date.
					</p>
				</div>
			</section>
		</main>
	);
}

async function ReleaseBoard() {
	let loaded;
	try {
		loaded = await fetchReleaseMarkets();
	} catch {
		loaded = null;
	}
	const groups = groupReleases(
		(loaded?.markets ?? [])
			.map((market) => estimateRelease(market))
			.filter((release): release is Release => release != null),
	);
	if (!loaded || groups.length === 0) {
		return (
			<section class="shell dashboard-board">
				<h2>Release markets are temporarily unavailable</h2>
				<p>Polymarket did not return any open model release markets.</p>
			</section>
		);
	}

	return (
		<>
			<section class="shell dashboard-board">
				<div class="section-heading">
					<div>
						<Eyebrow>Next by lab</Eyebrow>
						<h2>Earliest expected release</h2>
					</div>
					<p>
						The model from each lab that the market expects first. Updated{" "}
						{formatDateTime(loaded.fetchedAt)}.
					</p>
				</div>
				<div class="market-board">
					{groups.map(({ slug, name, next, releases: all }) => (
						<releases.Anchor class="valuation-card release-card" hash={slug}>
							<div class="valuation-card-top">
								<span>{name}</span>
								<span>
									{all.length} {plural(all.length, "model")}
								</span>
							</div>
							<p>{next.name}</p>
							<strong>{releaseDate(next)}</strong>
							<small>{releaseWindow(next)}</small>
							{next.contracts.some(wide) ? (
								<small class="warning">
									Wide bid–ask spread, less reliable
								</small>
							) : null}
						</releases.Anchor>
					))}
				</div>
			</section>

			{groups.map(({ slug, name, releases: all }) => (
				<section class="shell release-lab" id={slug}>
					<h2>{name}</h2>
					<div class="release-list">
						{all.map((release) => (
							<ReleaseEstimate release={release} />
						))}
					</div>
				</section>
			))}
		</>
	);
}

function releaseDate(release: Release) {
	return release.median
		? formatDate(release.median)
		: `After ${formatDate(release.lastDeadline)}`;
}

function releaseWindow(release: Release) {
	if (!release.median || !release.early) {
		return `${formatProbability(release.lastProbability)} chance by ${formatDate(release.lastDeadline)}`;
	}
	return release.late
		? `Likely ${formatDate(release.early)} – ${formatDate(release.late)}`
		: `Likely ${formatDate(release.early)} – after ${formatDate(release.lastDeadline)}`;
}

function ReleaseEstimate({ release }: { release: Release }) {
	return (
		<article>
			<header>
				<h3>{release.name}</h3>
				{release.contracts.some(wide) ? (
					<Caveat label="Wide bid–ask spread" warning>
						<p>
							At least one deadline has a bid–ask spread above Rai’s 10
							percentage-point warning threshold, so this date is less reliable.
						</p>
					</Caveat>
				) : null}
			</header>
			<div>
				<strong>{releaseDate(release)}</strong>
				<small>{releaseWindow(release)}</small>
			</div>
			<div class="distribution">
				{release.contracts.map((contract) => (
					<div class="distribution-row">
						<div class="distribution-label">
							<strong>By {formatDate(contract.deadline)}</strong>
							<span>{formatProbability(contract.probability)}</span>
						</div>
						<div class="track" aria-hidden="true">
							<span
								style={`inline-size:${Math.max(contract.probability * 100, 0.35)}%`}
							/>
						</div>
					</div>
				))}
			</div>
			<footer>
				<a href={release.url} target="_blank" rel="noreferrer">
					Polymarket
				</a>
				<span>{compactDollars.format(release.volume)} traded</span>
			</footer>
		</article>
	);
}

const compactDollars = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
	notation: "compact",
	maximumSignificantDigits: 3,
});

type LoadedMethod =
	| {
			kind: "ipo";
			method: IpoMethod;
			current: ReturnType<typeof calculate>;
			assumptions: Assumptions;
			fetchedAt?: string;
	  }
	| {
			kind: "threshold";
			method: TargetMethod;
			current: ReturnType<typeof calculateThresholds>;
			fetchedAt?: string;
	  };

function valuationValue(value: LoadedMethod) {
	return value.kind === "ipo"
		? value.current.presentImpliedValue
		: value.current.value;
}

function methodTitle(method: CompanyMethod) {
	return getMethod(method.method)?.content.frontmatter.title ?? method.method;
}

function methodLabel({ kind }: LoadedMethod) {
	return kind === "threshold" ? "Valuation targets" : "IPO ladder";
}

function methodSummary(method: CompanyMethod) {
	const provider = getProvider(method.data.provider)?.name;
	const dates = method.data.events
		.map(({ deadline }) => formatDate(deadline))
		.join(" and ");
	return method.method === "prediction-market-ipo"
		? `${provider} · first-day market value of an IPO by ${dates}`
		: `${provider} · open rise and fall targets through ${dates}`;
}

function methodWeights(loaded: LoadedMethod[]) {
	const families = new Map<string, { weight: number; methods: number }>();
	for (const value of loaded) {
		if (value.method.familyWeight === 0 || value.method.weight === 0) continue;
		const family = families.get(value.method.family);
		if (family) {
			family.methods += value.method.weight;
		} else {
			families.set(value.method.family, {
				weight: value.method.familyWeight,
				methods: value.method.weight,
			});
		}
	}
	const total = [...families.values()].reduce(
		(sum, family) => sum + family.weight,
		0,
	);

	return loaded.map((value) => {
		const family = families.get(value.method.family);
		return {
			value,
			weight:
				family && total > 0
					? (family.weight / total) * (value.method.weight / family.methods)
					: 0,
		};
	});
}

function formatDifference(value: number, total: number) {
	const difference = total === 0 ? 0 : value / total - 1;
	return `${difference > 0 ? "+" : ""}${formatProbability(difference)}`;
}

function wide(quote: Pick<Quote, "bid" | "ask">) {
	return quote.bid != null && quote.ask != null && quote.ask - quote.bid > 0.1;
}

function stale(quote: Quote) {
	return (
		quote.sourceUpdatedAt != null &&
		new Date(quote.fetchedAt).getTime() -
			new Date(quote.sourceUpdatedAt).getTime() >
			24 * 60 * 60 * 1000
	);
}

async function loadTargets(
	method: TargetMethod,
	participants = true,
): Promise<LoadedMethod> {
	const thresholds = await fetchTargets(method.data.events, participants);
	return {
		kind: "threshold",
		method,
		current: calculateThresholds(thresholds),
		fetchedAt: thresholds[0]?.fetchedAt,
	};
}

async function loadMethod(
	config: Company,
	method: CompanyMethod,
	participants = true,
): Promise<LoadedMethod> {
	if (method.id === "valuation-targets") {
		return loadTargets(method, participants);
	}

	// Without an IPO, the company is worth what the rise and fall targets imply.
	const targets = config.methods.find(({ id }) => id === "valuation-targets");
	const [outcomes, current] = await Promise.all([
		fetchLadder(method.data.events[0]),
		targets?.id === "valuation-targets" ? loadTargets(targets, false) : null,
	]);
	const assumptions = {
		discountRate: method.discountRate,
		expectedDate: method.data.events[0].deadline,
		noIpoCurrentValue: current ? valuationValue(current) : null,
	};
	return {
		kind: "ipo",
		method,
		current: calculate(outcomes, assumptions),
		assumptions,
		fetchedAt: outcomes[0]?.fetchedAt,
	};
}

function ArchivedCompanyPage({ config }: { config: ArchivedCompany }) {
	return (
		<Page
			title={`${config.name} valuation history`}
			description={config.description}
			head={Render.html(historyScript.tags)}
		>
			<main id="content">
				<section class="company-hero shell">
					<div>
						<Eyebrow>
							{config.sector} · {config.reason}
						</Eyebrow>
						<h1>{config.name}</h1>
						<p>{config.description}</p>
					</div>
				</section>
				<CompanyValuationHistory config={config} />
			</main>
		</Page>
	);
}

export const company = Route.get("/companies/:name", async (c) => {
	const catalog = await getCatalog();
	const archived = getArchivedCompany(catalog, c.params.name);
	if (archived) return <ArchivedCompanyPage config={archived} />;

	const config = getCompany(catalog, c.params.name);
	if (!config) {
		c.res.status = 404;
		return (
			<Page title="Company not found">
				<main id="content" class="shell empty-state">
					<Eyebrow>404 · Companies</Eyebrow>
					<h1>Rai does not cover this company.</h1>
					<dashboard.Anchor class="button">
						View supported companies
					</dashboard.Anchor>
				</main>
			</Page>
		);
	}

	const view = c.url.searchParams.get("view");
	if (view) {
		c.res.status = 404;
		return (
			<Page title="View not found">
				<main id="content" class="shell empty-state">
					<Eyebrow>404 · {config.name}</Eyebrow>
					<h1>This company view does not exist.</h1>
					<company.Anchor class="button" params={{ name: config.slug }}>
						View company methods
					</company.Anchor>
				</main>
			</Page>
		);
	}

	const requested = c.url.searchParams.get("method");
	if (requested) {
		const selected = getCompanyMethod(config, requested);
		if (!selected) {
			c.res.status = 404;
			return (
				<Page title="Method not found">
					<main id="content" class="shell empty-state">
						<Eyebrow>404 · {config.name}</Eyebrow>
						<h1>This method is not assigned to the company.</h1>
						<company.Anchor class="button" params={{ name: config.slug }}>
							View company methods
						</company.Anchor>
					</main>
				</Page>
			);
		}
		return c.redirect(`/companies/${config.slug}#${selected.id}`, 302);
	}

	const load = resolveBoard(config);
	return (
		<Page
			title={`${config.name} valuation`}
			description={config.description}
			head={Render.html(historyScript.tags)}
		>
			<main id="content">
				<section class="company-hero shell">
					<div>
						<Eyebrow>{config.sector}</Eyebrow>
						<h1>{config.name}</h1>
						<p>{config.description}</p>
					</div>
				</section>
				<CompanyValuationSummary config={config} load={load} />
				<CompanyValuationHistory config={config} />
				<CompanyMethods config={config} load={load} />
			</main>
		</Page>
	);
});

export const api = Route.get("/api", (c) => {
	expose(c.res.headers);
	return c.json({
		name: "Rai API",
		description:
			"Current private-company valuation estimates derived from public prediction-market data.",
		units,
		endpoints: {
			companies: {
				method: "GET",
				path: "/api/companies",
				description: "List supported companies and their configured methods.",
			},
			company: {
				method: "GET",
				path: "/api/companies/:name",
				description:
					"Get a company’s current combined valuation and method estimates.",
			},
			calculation: {
				method: "GET",
				path: "/api/companies/:name/methods/:method",
				description:
					"Get one method’s configuration, source observation, and full calculation.",
			},
		},
	});
});

export const apiCompanies = Route.get("/api/companies", async (c) => {
	expose(c.res.headers);
	const { companies } = await getCatalog();
	return c.json({
		companies: companies.map((config) => ({
			id: config.id,
			slug: config.slug,
			name: config.name,
			code: config.code,
			sector: config.sector,
			description: config.description,
			methods: config.methods.map((method) => ({
				id: method.id,
				type: method.method,
				title: methodTitle(method),
				provider: method.data.provider,
				links: {
					calculation: `/api/companies/${config.slug}/methods/${method.id}`,
					methodology: `/methodology/${method.method}`,
				},
			})),
			links: {
				api: `/api/companies/${config.slug}`,
				web: `/companies/${config.slug}`,
			},
		})),
	});
});

export const apiCompany = Route.get("/api/companies/:name", async (c) => {
	expose(c.res.headers);
	const catalog = await getCatalog();
	const config = getCompany(catalog, c.params.name);
	if (!config) {
		const archived = getArchivedCompany(catalog, c.params.name);
		return archived
			? c.json({ error: archived.description }, 410)
			: c.json({ error: "Company not found." }, 404);
	}

	try {
		const { estimate, failed, fetchedAt, loaded } = await loadBoard(
			config,
			false,
		);
		return c.json({
			company: {
				id: config.id,
				slug: config.slug,
				name: config.name,
				code: config.code,
				sector: config.sector,
				description: config.description,
			},
			units,
			valuation: {
				value: estimate.value,
				low: estimate.low,
				high: estimate.high,
				methodCount: estimate.methods,
				unavailableMethodCount: failed,
				fetchedAt,
			},
			methods: methodWeights(loaded).map(({ value, weight }) => ({
				id: value.method.id,
				type: value.method.method,
				label: methodLabel(value),
				provider: value.method.data.provider,
				value: valuationValue(value),
				weight,
				fetchedAt: value.fetchedAt,
				calculation: `/api/companies/${config.slug}/methods/${value.method.id}`,
			})),
			links: {
				web: `/companies/${config.slug}`,
			},
		});
	} catch (error) {
		return c.json(
			{
				error:
					error instanceof Error
						? error.message
						: "The company valuation is unavailable.",
				lastEstimate: config.last
					? { value: config.last.value, observedAt: config.last.observedAt }
					: null,
			},
			502,
		);
	}
});

export const apiCalculation = Route.get(
	"/api/companies/:name/methods/:method",
	async (c) => {
		expose(c.res.headers);
		const config = getCompany(await getCatalog(), c.params.name);
		const method = config
			? getCompanyMethod(config, c.params.method)
			: undefined;
		if (!config || !method) {
			c.res.status = 404;
			return c.json({ error: "Company method not found." });
		}

		try {
			const loaded = await loadMethod(config, method);
			return c.json({
				company: {
					id: config.id,
					slug: config.slug,
					name: config.name,
					code: config.code,
				},
				units,
				method: {
					id: method.id,
					type: method.method,
					title: methodTitle(loaded.method),
					provider: method.data.provider,
					configuration: method,
				},
				observation: {
					fetchedAt: loaded.fetchedAt,
					value: valuationValue(loaded),
					calculation: loaded.current,
				},
				links: {
					company: `/api/companies/${config.slug}`,
					web: `/companies/${config.slug}#${method.id}`,
					methodology: `/methodology/${method.method}`,
				},
			});
		} catch (error) {
			c.res.status = 502;
			return c.json({
				error:
					error instanceof Error
						? error.message
						: "The market source was unavailable.",
			});
		}
	},
);

async function loadBoard(config: Company, participants = true) {
	const results = await Promise.all(
		config.methods.map(async (method) => {
			try {
				return await loadMethod(config, method, participants);
			} catch {
				return null;
			}
		}),
	);
	const loaded = results.filter(
		(value): value is LoadedMethod => value != null,
	);
	if (loaded.length === 0) {
		throw new Error("No assigned valuation method is currently available.");
	}

	return {
		loaded,
		failed: config.methods.length - loaded.length,
		estimate: combineValuations(
			loaded.map((value) => ({
				family: value.method.family,
				familyWeight: value.method.familyWeight,
				value: valuationValue(value),
				weight: value.method.weight,
			})),
		),
		fetchedAt: loaded
			.map((value) => value.fetchedAt)
			.filter((value) => value != null)
			.sort()[0],
	};
}

async function collectValuations() {
	const { companies } = await getCatalog();
	const observations: ValuationObservation[] = [];
	const failures: string[] = [];
	for (let i = 0; i < companies.length; i += 4) {
		const batch = await Promise.all(
			companies
				.slice(i, i + 4)
				.map(async (config): Promise<ValuationObservation | null> => {
					try {
						const result = await loadBoard(config, false);
						return {
							companyId: config.id,
							companySlug: config.slug,
							value: result.estimate.value,
							low: result.estimate.low,
							high: result.estimate.high,
							methodCount: result.estimate.methods,
							unavailableMethodCount: result.failed,
							sourceFetchedAt: result.fetchedAt,
							inputs: methodWeights(result.loaded).map(({ value, weight }) => ({
								methodId: value.method.id,
								method: value.method.method,
								family: value.method.family,
								label: methodLabel(value),
								value: valuationValue(value),
								weight,
							})),
						};
					} catch {
						failures.push(config.slug);
						return null;
					}
				}),
		);
		observations.push(
			...batch.filter(
				(observation): observation is ValuationObservation =>
					observation != null,
			),
		);
	}

	return { observations, failures };
}

export const snapshotValuations = Route.get(
	"/api/cron/snapshot-valuations",
	async (c) => {
		c.res.headers.set("Cache-Control", "private, no-store");
		const secret = process.env.CRON_SECRET;
		if (!secret) {
			return c.json({ error: "CRON_SECRET is not configured." }, 503);
		}
		if (c.req.headers.get("authorization") !== `Bearer ${secret}`) {
			return c.json({ error: "Unauthorized." }, 401);
		}

		const observedAt = new Date();
		const [{ observations, failures }, prices] = await Promise.all([
			collectValuations(),
			fetchQqq().catch(() => null),
		]);
		if (observations.length === 0) {
			return c.json(
				{ error: "No company valuations were available for this run." },
				502,
			);
		}

		try {
			const recorded = await recordValuations(
				observations,
				failures.length,
				observedAt,
			);
			let benchmark = {
				symbol: "QQQ",
				fetched: prices != null,
				stored: false,
				inserted: 0,
			};
			if (prices) {
				try {
					const result = await recordMarketPrices(prices);
					benchmark = { ...benchmark, stored: true, inserted: result.inserted };
				} catch {
					// A benchmark failure must not discard the primary valuation snapshot.
				}
			}
			return c.json({
				success: true,
				...recorded,
				companies: observations.length,
				failures,
				benchmark,
			});
		} catch {
			return c.json(
				{ error: "The valuation snapshot could not be stored." },
				500,
			);
		}
	},
);

async function resolveBoard(config: Company, participants = true) {
	try {
		return { value: await loadBoard(config, participants), error: null };
	} catch (error) {
		return { value: null, error };
	}
}

function sourceMode(config: Company) {
	return config.methods.length > 0
		? { label: "Market live", class: "live" }
		: { label: "Last estimate", class: "dated" };
}

/** Whether only IPO odds, and no current-value market, support the estimate. */
function ipoOnly(config: Company) {
	return (
		config.methods.length > 0 &&
		config.methods.every(({ id }) => id === "ipo-ladder")
	);
}

function companyTransition(config: Company) {
	return `rai-company-${config.slug}`;
}

function valuationTransition(config: Company) {
	return `${companyTransition(config)}-valuation`;
}

function CompanyMarketCard({
	config,
	load,
	daily = false,
	transition = true,
}: {
	config: Company;
	load: ReturnType<typeof resolveBoard>;
	daily?: boolean;
	transition?: boolean;
}) {
	const mode = sourceMode(config);

	return (
		<company.Anchor
			class="valuation-card market-card"
			params={{ name: config.slug }}
			style={
				transition
					? `view-transition-name:${companyTransition(config)}`
					: undefined
			}
		>
			<div class="valuation-card-top">
				<span class={`status ${mode.class}`}>
					<i aria-hidden="true" /> {mode.label}
				</span>
				<span>{config.code}</span>
			</div>
			<CompanyMarketValue
				config={config}
				load={load}
				daily={daily}
				transition={transition}
			/>
		</company.Anchor>
	);
}

async function CompanyMarketValue({
	config,
	load,
	daily = false,
	transition = true,
}: {
	config: Company;
	load: ReturnType<typeof resolveBoard>;
	daily?: boolean;
	transition?: boolean;
}) {
	const previous = daily
		? getPreviousValuation(config.id).catch(() => undefined)
		: undefined;
	const result = await load;
	if (!result.value && config.last) {
		return (
			<div class="market-card-value">
				<p>
					<span>Last estimated valuation</span>
					<small>Not current</small>
				</p>
				<div class="valuation-card-estimate">
					<strong>{formatMoney(config.last.value, true)}</strong>
				</div>
				<div class="market-card-meta">
					<small>From {formatDateTime(config.last.observedAt)}</small>
					<b aria-hidden="true">↗</b>
				</div>
			</div>
		);
	}
	if (!result.value) {
		return (
			<div class="market-card-value unavailable">
				<p>Valuation signals</p>
				<strong>—</strong>
				<span>Market sources are temporarily unavailable.</span>
				<small>Open {config.name} to inspect its configured methods.</small>
			</div>
		);
	}

	const { estimate, failed, fetchedAt, loaded } = result.value;
	return (
		<div class="market-card-value">
			<p>
				<span>Estimated current valuation</span>
				<small>
					{failed > 0
						? "Partial estimate"
						: ipoOnly(config)
							? "IPO odds only · lower confidence"
							: loaded.length === 1
								? "One estimate"
								: `${loaded.length} estimates combined`}
				</small>
			</p>
			<div class="valuation-card-estimate">
				<strong
					style={
						transition
							? `view-transition-name:${valuationTransition(config)}`
							: undefined
					}
				>
					{formatMoney(estimate.value, true)}
				</strong>
				{previous ? (
					<DailyChange current={estimate.value} previous={previous} />
				) : null}
				{estimate.methods > 1 ? (
					<div>
						<span>Estimate range</span>
						<b>
							{formatMoney(estimate.low, true)}–
							{formatMoney(estimate.high, true)}
						</b>
					</div>
				) : null}
			</div>
			<div class="market-card-meta">
				<small>
					{fetchedAt
						? `Updated ${formatDateTime(fetchedAt)}`
						: "Update time unavailable"}
					{failed > 0
						? ` · ${failed} ${failed === 1 ? "estimate" : "estimates"} unavailable`
						: ""}
				</small>
				<b aria-hidden="true">↗</b>
			</div>
		</div>
	);
}

async function DailyChange(props: {
	current: number;
	previous: ReturnType<typeof getPreviousValuation>;
}) {
	const previous = await props.previous;
	if (!previous || previous.value <= 0) {
		return (
			<small class="daily-change neutral" aria-label="Daily change unavailable">
				<span>—</span>
				<b>1D</b>
			</small>
		);
	}

	const change = props.current / previous.value - 1;
	const state =
		change >= 0.00005
			? "positive"
			: change <= -0.00005
				? "negative"
				: "neutral";
	const label = `${formatPercentChange(change)} versus the previous Eastern Time day, based on the ${formatDateTime(previous.observedAt)} observation`;

	return (
		<small class={`daily-change ${state}`} aria-label={label} title={label}>
			<i aria-hidden="true">
				{state === "positive" ? "↑" : state === "negative" ? "↓" : "—"}
			</i>
			<span>{formatPercentChange(change)}</span>
			<b>1D</b>
		</small>
	);
}

function CompanyValuationSummary(props: {
	config: Company;
	load: ReturnType<typeof resolveBoard>;
}) {
	return (
		<section
			class="shell company-valuation"
			aria-label={`${props.config.name} current valuation`}
			style={`view-transition-name:${companyTransition(props.config)}`}
		>
			<CompanyValuationValue {...props} />
		</section>
	);
}

async function CompanyValuationHistory(props: {
	config: Pick<Company, "id" | "slug" | "name">;
}) {
	let history;
	try {
		history = await getValuationHistory(props.config.id);
	} catch {
		return (
			<section class="shell valuation-history history-empty">
				<Eyebrow>Valuation history</Eyebrow>
				<h2>Historical observations are temporarily unavailable</h2>
				<p>
					The current valuation and its source calculations remain available.
				</p>
			</section>
		);
	}

	if (history.length === 0) {
		return (
			<section class="shell valuation-history history-empty">
				<Eyebrow>Valuation history</Eyebrow>
				<h2>Daily tracking starts with the next snapshot</h2>
				<p>
					The scheduled observation records the Rai estimate and each available
					method input once per day.
				</p>
			</section>
		);
	}

	const first = history[0];
	const latest = history.at(-1);
	if (!first || !latest) return null;
	const volatility = realizedVolatility(sinceRevision(history));
	const revision = history.find((point, i) => point.revised && i > 0);

	return (
		<section
			class="shell valuation-history"
			aria-labelledby="valuation-history-title"
		>
			<header class="section-heading">
				<div>
					<Eyebrow>Valuation history</Eyebrow>
					<h2 id="valuation-history-title">
						Valuation and relative performance over time
					</h2>
				</div>
				<p>
					Switch between dollar estimates and performance normalized against
					Rai’s peer index and QQQ.
				</p>
			</header>
			<dl class="history-stats">
				<div>
					<dt>Observations</dt>
					<dd>{history.length}</dd>
				</div>
				<div>
					<dt>First recorded</dt>
					<dd>{formatDateTime(first.observedAt)}</dd>
				</div>
				<div>
					<dt>Latest recorded</dt>
					<dd>{formatDateTime(latest.observedAt)}</dd>
				</div>
				<div>
					<dt>Realized volatility</dt>
					<dd>{volatility ? formatProbability(volatility.value) : "—"}</dd>
					<small>
						{volatility
							? `${volatility.days}D window · annualized`
							: "Needs 8 daily observations"}
					</small>
				</div>
			</dl>
			<div class="history-chart-panel">
				<div class="history-chart-toolbar">
					<div
						class="history-chart-toggle history-chart-view"
						role="group"
						aria-label="Chart view"
					>
						<button
							type="button"
							aria-controls={`valuation-history-chart-${props.config.slug}`}
							aria-pressed="true"
							data-history-view="valuation"
						>
							Valuation
						</button>
						<button
							type="button"
							aria-controls={`valuation-history-chart-${props.config.slug}`}
							aria-pressed="false"
							data-history-view="performance"
						>
							Performance
						</button>
					</div>
					<div
						class="history-chart-toggle history-chart-range"
						role="group"
						aria-label="Chart timeframe"
					>
						<button
							type="button"
							aria-controls={`valuation-history-chart-${props.config.slug}`}
							aria-pressed="false"
							data-history-range="week"
						>
							1W
						</button>
						<button
							type="button"
							aria-controls={`valuation-history-chart-${props.config.slug}`}
							aria-pressed="true"
							data-history-range="max"
						>
							Max
						</button>
					</div>
				</div>
				<div
					class="history-chart"
					id={`valuation-history-chart-${props.config.slug}`}
					data-valuation-history
					data-history-company={props.config.name}
					role="img"
					aria-label={`${props.config.name} valuation history across ${history.length} daily ${plural(history.length, "observation")}, with valuation and normalized Rai Index and QQQ performance views, from ${formatDateTime(first.observedAt)} through ${formatDateTime(latest.observedAt)}.`}
				>
					<p>Loading interactive valuation chart…</p>
				</div>
				{Render.html(
					`<script type="application/json">${JSON.stringify(history).replaceAll("<", "\\u003c")}</script>`,
				)}
			</div>
			{history.length === 1 ? (
				<p class="history-note">
					The first point establishes a baseline. A trend line will form as
					daily observations accumulate.
				</p>
			) : null}
			{revision ? (
				<p class="history-note">
					Rai changed its methods on {formatDate(revision.observedAt)}. Values
					before and after that date are not directly comparable, so the
					performance view, Rai Index, daily change, and volatility leave out
					the jump between them.
				</p>
			) : null}
			<details class="history-method">
				<summary>How history calculations work</summary>
				<p>
					The performance view sets each available series to 100 at its first
					observation in the selected timeframe. The Rai Index compounds the
					equal-weighted daily returns of every other company available in
					consecutive snapshots; it excludes the company being viewed.
				</p>
				<p>
					QQQ is the Invesco QQQ ETF used as a public-market technology
					benchmark. Rai stores the raw daily close from{" "}
					<a
						href="https://www.alphavantage.co/documentation/#daily"
						target="_blank"
						rel="noreferrer"
					>
						Alpha Vantage
					</a>
					; non-trading days carry the latest prior close. This is a
					price-return comparison, not a dividend-adjusted total return.
				</p>
				<p>
					Rai calculates the annualized sample standard deviation of daily
					logarithmic changes over the latest 30 days. It waits for at least
					seven daily changes. This describes movement in Rai’s model estimate,
					not the risk of a traded security.
				</p>
			</details>
			<details class="history-table">
				<summary>View recorded values</summary>
				<div class="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Observed</th>
								<th>Rai estimate</th>
								<th>Method range</th>
								<th>Methods</th>
							</tr>
						</thead>
						<tbody>
							{history.toReversed().map((point) => (
								<tr>
									<th>{formatDateTime(point.observedAt)}</th>
									<td>{formatMoney(point.value, true)}</td>
									<td>
										{formatMoney(point.low, true)}–
										{formatMoney(point.high, true)}
									</td>
									<td>{point.methodCount}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</details>
		</section>
	);
}

async function CompanyValuationValue(props: {
	config: Company;
	load: ReturnType<typeof resolveBoard>;
}) {
	const previous = getPreviousValuation(props.config.id).catch(() => undefined);
	const result = await props.load;
	const { last } = props.config;
	if (!result.value && last) {
		return (
			<div>
				<Eyebrow>Last estimated valuation</Eyebrow>
				<div class="company-valuation-estimate">
					<strong>{formatMoney(last.value, true)}</strong>
				</div>
				<p>
					From {formatDateTime(last.observedAt)}. No usable market is available
					right now. If none returns within {graceDays} days of that estimate,
					Rai will stop estimating {props.config.name}.
				</p>
			</div>
		);
	}
	if (!result.value) {
		return (
			<p class="company-valuation-unavailable">
				The current valuation is temporarily unavailable. The configured methods
				remain available for inspection.
			</p>
		);
	}

	const { estimate, failed, fetchedAt, loaded } = result.value;
	const rows = methodWeights(loaded);
	const maximum = Math.max(
		estimate.value,
		...rows.map(({ value }) => valuationValue(value)),
	);

	return (
		<>
			<div>
				<Eyebrow>Estimated current valuation</Eyebrow>
				<div class="company-valuation-estimate">
					<strong
						style={`view-transition-name:${valuationTransition(props.config)}`}
					>
						{formatMoney(estimate.value, true)}
					</strong>
					<DailyChange current={estimate.value} previous={previous} />
				</div>
				<p>
					{ipoOnly(props.config)
						? `A lower-confidence estimate based only on what ${props.config.name} may be worth after an IPO. Companies tend to go public when they are doing well, so it probably reads high.`
						: estimate.methods === 1
							? `A market-derived estimate of what ${props.config.name} may be worth today. The full calculation and assumptions are shown below.`
							: `Rai combines ${estimate.methods} market-derived estimates into this current valuation.`}
				</p>
			</div>
			<dl>
				<div>
					<dt class="data-with-caveat">
						Estimate range
						{estimate.methods > 1 ? (
							<Caveat label="About the estimate range">
								<p>
									This is the lowest-to-highest method result, not a confidence
									interval.
								</p>
							</Caveat>
						) : null}
					</dt>
					<dd>
						{formatMoney(estimate.low, true)}–{formatMoney(estimate.high, true)}
					</dd>
				</div>
				<div>
					<dt>Estimates used</dt>
					<dd>{estimate.methods}</dd>
				</div>
				<div>
					<dt>How combined</dt>
					<dd>
						{estimate.methods === 1
							? "Single estimate"
							: estimate.families.length === 1 &&
								  new Set(loaded.map((value) => value.method.weight)).size === 1
								? "Equal weighting"
								: "Different weights"}
					</dd>
				</div>
				<div>
					<dt>Updated</dt>
					<dd>{fetchedAt ? formatDateTime(fetchedAt) : "Unavailable"}</dd>
				</div>
			</dl>
			<div class="valuation-comparison">
				<header>
					<div>
						<Eyebrow>How the estimate is built</Eyebrow>
						<h2>Combined estimate and inputs</h2>
					</div>
					<p>
						Each bar uses the same valuation scale. The percentage shows how
						much the method counts toward the combined estimate.
					</p>
				</header>
				<ol>
					<li class="total">
						<div>
							<strong>Rai estimate</strong>
							<span>Combined current valuation</span>
						</div>
						<div class="valuation-comparison-track" aria-hidden="true">
							<span
								style={`inline-size:${maximum === 0 ? 0 : (estimate.value / maximum) * 100}%`}
							/>
						</div>
						<small>Headline estimate</small>
						<b>{formatMoney(estimate.value, true)}</b>
					</li>
					{rows.map(({ value, weight }) => (
						<li>
							<div>
								<strong>{methodLabel(value)}</strong>
								<span>
									{formatDifference(valuationValue(value), estimate.value)}
								</span>
							</div>
							<div class="valuation-comparison-track" aria-hidden="true">
								<span
									style={`inline-size:${maximum === 0 ? 0 : (valuationValue(value) / maximum) * 100}%`}
								/>
							</div>
							<small>{formatProbability(weight)} of combined estimate</small>
							<b>{formatMoney(valuationValue(value), true)}</b>
						</li>
					))}
				</ol>
				{failed > 0 ? (
					<details class="inline-disclosure warning-disclosure">
						<summary>
							{failed} configured {plural(failed, "method")} unavailable
						</summary>
						<p>
							Unavailable methods are excluded before the active weights are
							normalized.
						</p>
					</details>
				) : null}
			</div>
		</>
	);
}

async function CompanyMethods(props: {
	config: Company;
	load: ReturnType<typeof resolveBoard>;
}) {
	const result = await props.load;
	if (!result.value) {
		return null;
	}
	const { estimate, failed, loaded } = result.value;
	const weights = methodWeights(loaded);

	return (
		<>
			<section class="shell company-methods-intro" id="methods">
				<div class="section-heading">
					<div>
						<Eyebrow>Detailed calculations</Eyebrow>
						<h2>Methods behind this estimate</h2>
					</div>
					<p>
						For readers who want the math, each method’s probability inputs,
						assumptions, sensitivity checks, and source markets are shown below.
					</p>
				</div>
				<nav aria-label={`${props.config.name} valuation methods`}>
					{weights.map(({ value, weight }, i) => (
						<company.Anchor
							params={{ name: props.config.slug }}
							hash={value.method.id}
						>
							<span>{String(i + 1).padStart(2, "0")}</span>
							<div>
								<strong>{methodTitle(value.method)}</strong>
								<small>
									{formatMoney(valuationValue(value), true)} ·{" "}
									{formatProbability(weight)} of combined estimate
								</small>
							</div>
							<b aria-hidden="true">↓</b>
						</company.Anchor>
					))}
				</nav>
				{failed > 0 ? (
					<details class="inline-disclosure warning-disclosure">
						<summary>
							{failed} configured {plural(failed, "method")} unavailable
						</summary>
						<p>The unavailable calculation is omitted from this list.</p>
					</details>
				) : null}
			</section>
			{weights.map(({ value, weight }, i) => (
				<article class="company-method" id={value.method.id}>
					<header class="shell company-method-header">
						<div class="prose">
							<Eyebrow>
								Method {String(i + 1).padStart(2, "0")} ·{" "}
								{value.method.family.replaceAll("-", " ")}
							</Eyebrow>
							<h2>{methodTitle(value.method)}</h2>
							<p>{methodSummary(value.method)}</p>
							<nav aria-label={`${methodTitle(value.method)} resources`}>
								<methodology.Anchor params={{ method: value.method.method }}>
									Read methodology <span aria-hidden="true">↗</span>
								</methodology.Anchor>
								<apiCalculation.Anchor
									params={{
										name: props.config.slug,
										method: value.method.id,
									}}
									target="_blank"
								>
									View API response <span aria-hidden="true">↗</span>
								</apiCalculation.Anchor>
							</nav>
						</div>
						<div class="company-method-value">
							<span>Method estimate</span>
							<strong>{formatMoney(valuationValue(value), true)}</strong>
							<dl>
								<div>
									<dt>Difference from Rai estimate</dt>
									<dd>
										{formatDifference(valuationValue(value), estimate.value)}
									</dd>
								</div>
								<div>
									<dt>Share of combined estimate</dt>
									<dd>{formatProbability(weight)}</dd>
								</div>
								<div>
									<dt>Updated</dt>
									<dd>
										{value.fetchedAt
											? formatDateTime(value.fetchedAt)
											: "Unavailable"}
									</dd>
								</div>
							</dl>
						</div>
					</header>
					{value.kind === "threshold" ? (
						<ThresholdAnalysis config={props.config} value={value} />
					) : (
						<IpoAnalysis config={props.config} value={value} />
					)}
				</article>
			))}
		</>
	);
}

function IpoAnalysis(props: {
	config: Company;
	value: Extract<LoadedMethod, { kind: "ipo" }>;
}) {
	const { config, value } = props;
	const { current, assumptions } = value;

	const lowRate = assumptions.discountRate / 2;
	const highRate = assumptions.discountRate * 2;
	const lowPresent = calculate(current.outcomes, {
		...assumptions,
		discountRate: lowRate,
	}).presentImpliedValue;
	const highPresent = calculate(current.outcomes, {
		...assumptions,
		discountRate: highRate,
	}).presentImpliedValue;
	const privateValue = assumptions.noIpoCurrentValue;
	const [lowPrivate, highPrivate] =
		privateValue == null
			? []
			: [0.75, 1.25].map((factor) => ({
					value: privateValue * factor,
					result: calculate(current.outcomes, {
						...assumptions,
						noIpoCurrentValue: privateValue * factor,
					}).presentImpliedValue,
				}));

	return (
		<>
			<section class="shell metric-grid">
				<Metric
					label={
						config.methods.length === 1
							? "Rai current valuation"
							: "IPO-cap current equivalent"
					}
					value={formatMoney(current.presentImpliedValue, true)}
					note={
						config.methods.length === 1
							? "Single-method estimate · IPO-cap current equivalent"
							: "Public market cap based on outstanding shares"
					}
					accent
				/>
				<Metric
					label="Conditional IPO valuation"
					value={formatMoney(current.conditionalIpoValue)}
					note="Assuming an IPO by the deadline"
				/>
				<Metric
					label="Discounted IPO scenario"
					value={formatMoney(current.discountedIpoValue)}
					note={`IPO branch discounted ${current.years.toFixed(2)} years`}
				/>
				<Metric
					label="Probability of IPO"
					value={formatProbability(current.ipoProbability)}
					note={`By ${formatDate(assumptions.expectedDate)}`}
				/>
			</section>

			<section class="shell section" id={`${value.method.id}-distribution`}>
				<div class="section-heading">
					<div>
						<Eyebrow>Probability distribution</Eyebrow>
						<h3>Normalized market probabilities</h3>
					</div>
					<p>
						The chart shows the probability Rai uses for each possible outcome.
						Source values and adjustment details are in the audit table.
					</p>
				</div>
				<Distribution result={current} />
				<details>
					<summary>Open audit table</summary>
					<AuditTable result={current} />
				</details>
			</section>

			<section class="dark-section" id={`${value.method.id}-calculation`}>
				<div class="shell">
					<div class="section-heading">
						<div>
							<Eyebrow>Calculation details</Eyebrow>
							<h3>IPO-ladder calculation</h3>
						</div>
						<p>
							All monetary values are calculated internally in millions of US
							dollars.
						</p>
					</div>
					<ol class="formula-steps">
						<li>
							<span>01</span>
							<div>
								<h4>Normalize the ladder</h4>
								<p>
									Each raw probability ÷{" "}
									{formatProbability(current.rawProbabilitySum)}
								</p>
							</div>
							<strong>100.0%</strong>
						</li>
						<li>
							<span>02</span>
							<div>
								<h4>Weight IPO outcomes</h4>
								<p>Σ conditional probability × assigned bracket value</p>
							</div>
							<strong>{formatMoney(current.conditionalIpoValue)}</strong>
						</li>
						<li>
							<span>03</span>
							<div>
								<h4>Discount the future IPO branch</h4>
								<p>
									IPO scenario ÷ (1 +{" "}
									{formatProbability(assumptions.discountRate)})^
									{current.years.toFixed(2)}
								</p>
							</div>
							<strong>{formatMoney(current.discountedIpoValue)}</strong>
						</li>
						<li>
							<span>04</span>
							<div>
								<h4>
									{privateValue == null
										? "Use the IPO value alone"
										: "Combine both outcomes"}
								</h4>
								<p>
									{privateValue == null
										? "No market tracks the current private value, so the chance of no IPO is left out"
										: `IPO odds × discounted IPO value + no-IPO odds × the ${formatMoney(privateValue)} valuation-targets estimate`}
								</p>
							</div>
							<strong>{formatMoney(current.presentImpliedValue)}</strong>
						</li>
					</ol>
				</div>
			</section>

			<section class="shell section split">
				<div class="prose">
					<Eyebrow>Assumptions</Eyebrow>
					<h3>Assumptions behind this estimate</h3>
					<p>
						Closed brackets use their midpoint. The lowest bracket uses 75% of
						its upper limit and the highest uses 120% of its lower limit.
					</p>
					<p>
						{privateValue == null
							? "Rai has no market for the current private value. It uses the IPO value alone, which probably reads high because companies tend to go public when they are doing well."
							: "If there is no IPO, Rai uses the current value from the valuation-targets method. That value is already current, so it is not discounted."}
					</p>
				</div>
				<AssumptionList assumptions={assumptions} />
			</section>

			<section class="shell section">
				<div class="section-heading">
					<div>
						<Eyebrow>Sensitivity</Eyebrow>
						<h3>One-variable sensitivity analysis</h3>
					</div>
					<p>Each check changes one assumption and keeps the others.</p>
				</div>
				<div class="sensitivity-grid">
					<Metric
						label={`${formatProbability(lowRate)} discount rate`}
						value={formatMoney(lowPresent)}
					/>
					<Metric
						label={`${formatProbability(highRate)} discount rate`}
						value={formatMoney(highPresent)}
					/>
					{[lowPrivate, highPrivate].map((scenario) =>
						scenario ? (
							<Metric
								label={`${formatMoney(scenario.value)} no-IPO value`}
								value={formatMoney(scenario.result)}
							/>
						) : null,
					)}
				</div>
			</section>

			<section class="shell section">
				<div class="section-heading">
					<div>
						<Eyebrow>Source markets</Eyebrow>
						<h3>Polymarket source quotes</h3>
					</div>
					<ProviderIdentity
						id="polymarket"
						note="Gamma API · tight midpoint, then last trade"
					/>
				</div>
				<div class="source-list">
					{current.outcomes.map((outcome) => (
						<article>
							<div>
								<span class="badge">{outcome.selectedMethod}</span>
								<h4>{outcome.label}</h4>
								<p>{outcome.sourceQuestion}</p>
							</div>
							<dl>
								<div>
									<dt>Bid / ask</dt>
									<dd class="data-with-caveat">
										<span>
											{outcome.bid == null
												? "—"
												: formatProbability(outcome.bid)}{" "}
											/{" "}
											{outcome.ask == null
												? "—"
												: formatProbability(outcome.ask)}
										</span>
										{wide(outcome) ? (
											<Caveat label="Wide bid–ask spread" warning>
												<p>
													The spread is{" "}
													{formatProbability(
														(outcome.ask ?? 0) - (outcome.bid ?? 0),
													)}
													, above Rai’s 10 percentage-point warning threshold.
												</p>
											</Caveat>
										) : null}
									</dd>
								</div>
								<div>
									<dt>Volume</dt>
									<dd>
										{outcome.volume == null
											? "—"
											: `$${Math.round(outcome.volume).toLocaleString("en-US")}`}
									</dd>
								</div>
								<div>
									<dt>Provider / fetched</dt>
									<dd class="data-with-caveat">
										<span>
											{outcome.sourceUpdatedAt
												? formatDateTime(outcome.sourceUpdatedAt)
												: "—"}{" "}
											/ {formatDateTime(outcome.fetchedAt)}
										</span>
										{stale(outcome) ? (
											<Caveat label="Provider record may be stale" warning>
												<p>
													The provider record was last updated more than 24
													hours before Rai fetched it.
												</p>
											</Caveat>
										) : null}
									</dd>
								</div>
							</dl>
							<a href={outcome.sourceUrl} target="_blank" rel="noreferrer">
								View market <span aria-hidden="true">↗</span>
							</a>
						</article>
					))}
				</div>
			</section>

			<details class="shell disclosure disclosure-details">
				<summary>Important limitations</summary>
				<div class="prose">
					<h3>Scope and limitations</h3>
					<p>
						Prediction prices may be illiquid, stale, or distorted. Open-ended
						brackets require judgment. First-day IPO market capitalization is
						not intrinsic value, and this model does not account for future
						dilution, capital raised, or operating fundamentals.
					</p>
					<p>
						This estimate is not an ownership interest in {config.name}, an
						offer to buy or sell securities, or investment advice.
					</p>
				</div>
			</details>
		</>
	);
}

function ThresholdAnalysis(props: {
	config: Company;
	value: Extract<LoadedMethod, { kind: "threshold" }>;
}) {
	const { config, value } = props;
	const { current, method } = value;

	return (
		<>
			<section class="shell metric-grid">
				<Metric
					label="Estimated current value"
					value={formatMoney(current.value, true)}
					note="This method’s input to the Rai current valuation"
					accent
				/>
				<Metric
					label="Best-fitting range"
					value={`${formatMoney(current.low)}–${formatMoney(current.high)}`}
					note="Middle 80% of the values that fit the quotes"
				/>
				<Metric
					label="Nearest target below"
					value={formatMoney(current.lower)}
					note="Not yet reached, so the value should be above it"
				/>
				<Metric
					label="Nearest target above"
					value={formatMoney(current.upper)}
					note="Not yet reached, so the value should be below it"
				/>
			</section>

			<section class="shell section" id={`${method.id}-distribution`}>
				<div class="section-heading">
					<div>
						<Eyebrow>Market quotes</Eyebrow>
						<h3>Chance of reaching each target</h3>
					</div>
					<p>
						Each contract prices the chance that {config.name}’s valuation
						reaches a target at any time before its deadline.{" "}
						<a
							href={method.data.events[0]?.url}
							target="_blank"
							rel="noreferrer"
						>
							Read the source rules <span aria-hidden="true">↗</span>
						</a>
						.
					</p>
				</div>
				{[...Map.groupBy(current.thresholds, ({ deadline }) => deadline)].map(
					([deadline, thresholds]) => (
						<>
							<h4 class="distribution-deadline">By {formatDate(deadline)}</h4>
							<div class="distribution">
								{thresholds.map((threshold) => (
									<div
										class={
											threshold.direction === "down"
												? "distribution-row distribution-row-muted"
												: "distribution-row"
										}
									>
										<div class="distribution-label">
											<strong>{threshold.label}</strong>
											<span>{formatProbability(threshold.rawProbability)}</span>
										</div>
										<div class="track" aria-hidden="true">
											<span
												style={`inline-size:${Math.max(threshold.rawProbability * 100, 0.35)}%`}
											/>
										</div>
										<div class="distribution-detail">
											<span>
												{formatProbability(threshold.fittedProbability)} fitted
											</span>
										</div>
									</div>
								))}
							</div>
						</>
					),
				)}
			</section>

			<section class="dark-section" id={`${method.id}-calculation`}>
				<div class="shell">
					<div class="section-heading">
						<div>
							<Eyebrow>Calculation details</Eyebrow>
							<h3>From targets to a current value</h3>
						</div>
						<p>
							A target close to today’s value is likely to be reached, and a
							distant one is not. The quotes on both sides therefore show where
							the value sits now.
						</p>
					</div>
					<ol class="formula-steps">
						<li>
							<span>01</span>
							<div>
								<h4>Select market quotes</h4>
								<p>
									Use every target that is still open. Targets already reached
									are left out
								</p>
							</div>
							<strong>{current.thresholds.length} contracts</strong>
						</li>
						<li>
							<span>02</span>
							<div>
								<h4>Bound the current value</h4>
								<p>
									It must lie between the nearest open targets below and above
								</p>
							</div>
							<strong>
								{formatMoney(current.lower)}–{formatMoney(current.upper)}
							</strong>
						</li>
						<li>
							<span>03</span>
							<div>
								<h4>Score every value in that range</h4>
								<p>
									Compare the quotes with the chance that a random walk from
									each value touches each target. Wide quotes count for less
								</p>
							</div>
							<strong>
								{formatMoney(current.low)}–{formatMoney(current.high)}
							</strong>
						</li>
						<li>
							<span>04</span>
							<div>
								<h4>Average the values by score</h4>
								<p>Better-fitting values count for more</p>
							</div>
							<strong>{formatMoney(current.value, true)}</strong>
						</li>
					</ol>
				</div>
			</section>

			<section class="shell section">
				<div class="section-heading">
					<div>
						<Eyebrow>Source markets</Eyebrow>
						<h3>Polymarket valuation targets</h3>
					</div>
					<ProviderIdentity
						id={value.method.data.provider}
						note="Gamma and Data APIs"
					/>
				</div>
				<div class="source-list source-list-four">
					{current.thresholds.map((threshold) => {
						return (
							<article>
								<div>
									<span class="badge">{threshold.selectedMethod}</span>
									<h4>
										{threshold.label} by {formatDate(threshold.deadline)}
									</h4>
									<p>{threshold.sourceQuestion}</p>
								</div>
								<dl>
									<div>
										<dt>Source / fitted</dt>
										<dd class="data-with-caveat">
											<span>
												{formatProbability(threshold.rawProbability)} /{" "}
												{formatProbability(threshold.fittedProbability)}
											</span>
											{Math.abs(
												threshold.rawProbability - threshold.fittedProbability,
											) > 0.1 ? (
												<Caveat label="About this fitted target" warning>
													<p>
														The estimate explains this quote poorly: the two
														differ by more than 10 percentage points.
													</p>
												</Caveat>
											) : null}
										</dd>
									</div>
									<div>
										<dt>Bid / ask</dt>
										<dd class="data-with-caveat">
											<span>
												{threshold.bid == null
													? "—"
													: formatProbability(threshold.bid)}{" "}
												/{" "}
												{threshold.ask == null
													? "—"
													: formatProbability(threshold.ask)}
											</span>
											{wide(threshold) ? (
												<Caveat label="Wide bid–ask spread" warning>
													<p>
														The spread is{" "}
														{formatProbability(
															(threshold.ask ?? 0) - (threshold.bid ?? 0),
														)}
														, so Rai uses the last trade when there is one and
														gives this quote less weight.
													</p>
												</Caveat>
											) : null}
										</dd>
									</div>
									<div>
										<dt>Wallets / volume</dt>
										<dd class="data-with-caveat">
											<span>
												{threshold.participants == null
													? "—"
													: threshold.participants.toLocaleString("en-US")}{" "}
												{" / "}
												{threshold.volume == null
													? "—"
													: `$${Math.round(threshold.volume).toLocaleString("en-US")}`}
											</span>
											<Caveat label="About wallet counts">
												<p>
													These are trading wallets, not verified people. They
													are diagnostic only and do not affect the fit.
												</p>
											</Caveat>
										</dd>
									</div>
									<div>
										<dt>Provider / fetched</dt>
										<dd class="data-with-caveat">
											<span>
												{threshold.sourceUpdatedAt
													? formatDateTime(threshold.sourceUpdatedAt)
													: "—"}{" "}
												/ {formatDateTime(threshold.fetchedAt)}
											</span>
											{stale(threshold) ? (
												<Caveat label="Provider record may be stale" warning>
													<p>
														The provider record was last updated more than 24
														hours before Rai fetched it.
													</p>
												</Caveat>
											) : null}
										</dd>
									</div>
								</dl>
								<a href={threshold.sourceUrl} target="_blank" rel="noreferrer">
									View market <span aria-hidden="true">↗</span>
								</a>
							</article>
						);
					})}
				</div>
			</section>

			<details class="shell disclosure disclosure-details">
				<summary>Important limitations</summary>
				<div class="prose">
					<h3>Scope and limitations</h3>
					<p>
						The contracts resolve on valuations reported by Nasdaq Private
						Market, or on public market value after a listing. Private-market
						valuations can differ from a funding round or an IPO price. Thin
						markets move this estimate easily, and the random-walk model ignores
						sudden jumps such as a new round.
					</p>
					<p>
						This estimate is not an ownership interest in {config.name}, an
						offer to buy or sell securities, or investment advice.
					</p>
				</div>
			</details>
		</>
	);
}

function ProviderIdentity(props: { id: string; note: string }) {
	const provider = getProvider(props.id);
	if (!provider) return null;

	return (
		<div class="provider-identity">
			<a
				href={provider.website}
				target="_blank"
				rel="noreferrer"
				aria-label={`${provider.name} website`}
			>
				{provider.asset ? (
					<img src={polymarket} alt="" width="36" height="36" />
				) : null}
				<strong>{provider.name}</strong>
			</a>
			<small>
				{props.note} ·{" "}
				<a href={provider.docs} target="_blank" rel="noreferrer">
					API docs
				</a>{" "}
				·{" "}
				<a href={provider.terms} target="_blank" rel="noreferrer">
					terms
				</a>
			</small>
		</div>
	);
}

function MethodSources(props: { method: string }) {
	const sources = getMethodProviders(props.method);

	return (
		<section class="method-sources" id="data-sources">
			<Eyebrow>Data provenance</Eyebrow>
			<h2>Data sources and permissions</h2>
			<p>
				Provider names identify the origin of source data. Open a provider’s
				notice for usage and attribution context.
			</p>
			<div class="provider-grid">
				{sources.map((provider) => (
					<article>
						<header>
							<div class="provider-name">
								{provider.asset ? (
									<img src={polymarket} alt="" width="44" height="44" />
								) : null}
								<h3>{provider.name}</h3>
							</div>
							<span class={`provider-status ${provider.status}`}>
								{provider.status === "active"
									? "Active source"
									: "Permission required"}
							</span>
						</header>
						<p>{provider.description}</p>
						<details class="provider-notice">
							<summary>Usage and attribution</summary>
							<p>{provider.notice}</p>
						</details>
						<nav aria-label={`${provider.name} source documentation`}>
							<a href={provider.website} target="_blank" rel="noreferrer">
								Provider
							</a>
							<a href={provider.docs} target="_blank" rel="noreferrer">
								Data documentation
							</a>
							<a href={provider.terms} target="_blank" rel="noreferrer">
								Terms
							</a>
							{provider.brand ? (
								<a href={provider.brand} target="_blank" rel="noreferrer">
									Brand assets
								</a>
							) : null}
						</nav>
					</article>
				))}
			</div>
		</section>
	);
}

export const methodologies = Route.get("/methodology", async () => {
	const { companies } = await getCatalog();
	return (
		<Page
			title="Valuation methodologies"
			description="A plain-language directory of Rai’s Polymarket-based company valuation methods and their distinct measurement targets."
		>
			<MethodologiesPage companies={companies} />
		</Page>
	);
});

function MethodologiesPage({ companies }: { companies: Company[] }) {
	const applied = new Set<string>(
		companies.flatMap((company) =>
			company.methods.map((assignment) => assignment.method),
		),
	);
	applied.add(ensemble);

	return (
		<main id="content">
			<section class="methodology-hero">
				<div class="shell">
					<Eyebrow>Methodology</Eyebrow>
					<div class="methodology-hero-grid">
						<h1>Different contracts, one derived current estimate.</h1>
						<div class="prose">
							<p>
								The IPO ladder estimates a current equivalent of future
								first-day public capitalization. The valuation-targets method
								finds the current value that best explains the odds of rising or
								falling to set levels.
							</p>
							<p>
								Rai’s ensemble then combines those comparable current-equivalent
								outputs with explicit method and evidence-family weights.
							</p>
						</div>
					</div>
					<dl class="methodology-stats">
						<div>
							<dt>Documented {plural(methods.length, "method", "methods")}</dt>
							<dd>{methods.length}</dd>
						</div>
						<div>
							<dt>Currently applied</dt>
							<dd>{applied.size}</dd>
						</div>
						<div>
							<dt>Active data source</dt>
							<dd>Polymarket</dd>
						</div>
					</dl>
				</div>
			</section>

			<section
				class="shell methodology-catalog"
				aria-labelledby="method-directory"
			>
				<header class="methodology-catalog-heading prose">
					<Eyebrow>Method directory</Eyebrow>
					<h2 id="method-directory">What each method does</h2>
					<p>
						These summaries omit the math. Open a method for its complete
						definition and data-source requirements.
					</p>
				</header>

				<div class="methodology-cards">
					{methods.map((method, i) => {
						const companiesUsingMethod =
							method.name === ensemble
								? companies
								: companies.filter((company) =>
										company.methods.some(
											(assignment) => assignment.method === method.name,
										),
									);
						const sources = getMethodProviders(method.name);
						const inactive =
							method.content.frontmatter.status.startsWith("Inactive");

						return (
							<article class="methodology-card">
								<header>
									<span class="methodology-number">
										{String(i + 1).padStart(2, "0")}
									</span>
									<span
										class={`methodology-status ${inactive ? "inactive" : "active"}`}
									>
										{method.content.frontmatter.status}
									</span>
								</header>
								<h2>{method.content.frontmatter.title}</h2>
								<p>{method.content.frontmatter.summary}</p>
								<dl>
									<div>
										<dt>Use</dt>
										<dd>
											{companiesUsingMethod.length
												? `${companiesUsingMethod.length} company ${
														companiesUsingMethod.length === 1
															? "model"
															: "models"
													}`
												: "Not currently assigned"}
										</dd>
									</div>
									<div>
										<dt>Sources</dt>
										<dd>
											{sources.length
												? sources.map((source) => source.name).join(", ")
												: "None configured"}
										</dd>
									</div>
								</dl>
								<methodology.Anchor
									class="methodology-card-link"
									params={{ method: method.name }}
								>
									Read the full method <span aria-hidden="true">→</span>
								</methodology.Anchor>
							</article>
						);
					})}
				</div>
			</section>

			<section class="shell methodology-primer">
				<div class="prose">
					<Eyebrow>How to read the results</Eyebrow>
					<h2>Read each result according to its target.</h2>
				</div>
				<ol>
					<li>
						<span>01</span>
						<div>
							<strong>Start with evidence</strong>
							<p>Polymarket supplies contract prices and source rules.</p>
						</div>
					</li>
					<li>
						<span>02</span>
						<div>
							<strong>Convert to a current equivalent</strong>
							<p>
								Each method applies its documented time and scenario assumptions
								before it enters the combined estimate.
							</p>
						</div>
					</li>
					<li>
						<span>03</span>
						<div>
							<strong>Combine with explicit weights</strong>
							<p>
								Rai averages within evidence families first, then across
								families. The input range remains visible beside the result.
							</p>
						</div>
					</li>
				</ol>
			</section>
		</main>
	);
}

export const roadmap = Route.get("/roadmap", () => (
	<Page
		title="Public roadmap"
		description="Rai’s public roadmap for valuation research, broader market coverage, method calibration, and the long-term Rai Stone instrument concept."
	>
		<RoadmapPage />
	</Page>
));

function RoadmapPage() {
	const underway = roadmapItems.filter(
		(item) => item.status === "underway",
	).length;
	const gated = roadmapItems.filter(
		(item) => item.status === "permission-gated",
	).length;

	return (
		<main id="content">
			<section class="roadmap-hero">
				<div class="shell">
					<Eyebrow>Public roadmap · reviewed August 6, 2026</Eyebrow>
					<div class="roadmap-hero-grid">
						<h1>Research directions and product hypotheses.</h1>
						<div class="prose">
							<p>
								This page records work Rai may pursue. It is a research queue,
								not a committed release schedule.
							</p>
							<p>
								Items advance when their data, validation, permission, and legal
								requirements are sufficiently clear.
							</p>
						</div>
					</div>
					<dl class="roadmap-stats">
						<div>
							<dt>Tracked workstreams</dt>
							<dd>{roadmapItems.length}</dd>
						</div>
						<div>
							<dt>Underway</dt>
							<dd>{underway}</dd>
						</div>
						<div>
							<dt>Permission-gated</dt>
							<dd>{gated}</dd>
						</div>
					</dl>
				</div>
			</section>

			<nav class="shell roadmap-index" aria-label="Roadmap sections">
				{roadmapStages.map((stage) => (
					<roadmap.Anchor hash={stage.id}>
						<span>{stage.label}</span>
						<strong>{stage.title}</strong>
					</roadmap.Anchor>
				))}
			</nav>

			<div class="shell roadmap-sections">
				{roadmapStages.map((stage) => (
					<section class="roadmap-stage" id={stage.id}>
						<header class="prose">
							<Eyebrow>{stage.label}</Eyebrow>
							<h2>{stage.title}</h2>
							<p>{stage.description}</p>
						</header>
						<div class="roadmap-items">
							{roadmapItems
								.filter((item) => item.stage === stage.id)
								.map((item) => (
									<article class="roadmap-item" id={item.id}>
										<header>
											<h3>{item.title}</h3>
											<span class={`badge roadmap-status ${item.status}`}>
												{roadmapStatus[item.status]}
											</span>
										</header>
										<p>{item.summary}</p>
										<ul>
											{item.points.map((point) => (
												<li>{point}</li>
											))}
										</ul>
										{item.id === "rai-stone" ? (
											<div class="stone-model">
												<h4>Proposed value path</h4>
												<ol>
													<li>
														<span>01</span>
														<strong>Market ladder</strong>
														<p>
															Eligible contracts define priced company outcomes.
														</p>
													</li>
													<li>
														<span>02</span>
														<strong>Position basket</strong>
														<p>
															Rules determine collateral and contract exposure.
														</p>
													</li>
													<li>
														<span>03</span>
														<strong>Reference NAV</strong>
														<p>
															Market marks and Rai’s math produce an auditable
															value.
														</p>
													</li>
													<li>
														<span>04</span>
														<strong>Stone unit</strong>
														<p>
															A future legal instrument could track that NAV.
														</p>
													</li>
												</ol>
												<p class="roadmap-note">
													No Rai Stone exists today. Public access cannot be
													assumed and would depend on the instrument’s legal
													classification, licensed distribution, and investor
													eligibility.
												</p>
											</div>
										) : null}
									</article>
								))}
						</div>
					</section>
				))}
			</div>
		</main>
	);
}

export const health = Route.get("/health", (c) =>
	c.json({
		status: "ok",
		framework: "ovr",
		methods: methods.length,
	}),
);

/**
 * Lists anything that needs a person, such as a company that lost its market.
 * `.github/workflows/market-status.yml` turns problems into a GitHub issue.
 */
export const status = Route.get("/api/status", async (c) => {
	expose(c.res.headers);
	c.res.headers.set("Cache-Control", "private, no-store");
	const [catalog, recorded, latest] = await Promise.all([
		getCatalog(),
		getRecordedCompanies(),
		getLatestRun(),
	]).catch(() => []);
	if (!catalog || !recorded) {
		return c.json(
			{ ok: false, problems: ["Rai could not load its companies."] },
			503,
		);
	}

	const problems = [...catalog.problems];
	if (!latest || Date.now() - new Date(latest).getTime() > 26 * 3_600_000) {
		problems.push(
			`No daily snapshot has been recorded since ${latest ? formatDateTime(latest) : "tracking began"}.`,
		);
	}
	for (const { slug, observedAt } of recorded) {
		const config = getCompany(catalog, slug);
		if (config?.last && latest && observedAt < latest) {
			problems.push(
				`${config.name} was left out of the latest snapshot. Its last estimate is from ${formatDateTime(observedAt)}, and it leaves the board after ${graceDays} days without one.`,
			);
		}
	}
	return c.json({
		ok: problems.length === 0,
		problems,
		latestSnapshot: latest ?? null,
		companies: catalog.companies.length,
	});
});

export const methodology = Route.get("/methodology/:method", async (c) => {
	const alias = new Map([
		["polymarket-ipo", "prediction-market-ipo"],
		[
			"polymarket-valuation-thresholds",
			"prediction-market-valuation-thresholds",
		],
	]).get(c.params.method);
	if (alias) return c.redirect(`/methodology/${alias}`, 301);

	const method = getMethod(c.params.method);
	if (!method) {
		c.res.status = 404;
		return (
			<Page title="Method not found">
				<main id="content" class="shell empty-state">
					<Eyebrow>404 · Methodology</Eyebrow>
					<h1>No Markdown file matches this method.</h1>
					<methodology.Anchor
						class="button"
						params={{ method: "prediction-market-ipo" }}
					>
						View the IPO method
					</methodology.Anchor>
				</main>
			</Page>
		);
	}

	const position = methods.indexOf(method);
	const previous = position > 0 ? methods[position - 1] : undefined;
	const next =
		position < methods.length - 1 ? methods[position + 1] : undefined;
	const entry = method.content;
	const { companies } = await getCatalog();
	const applied =
		method.name === ensemble
			? companies.length
			: companies.filter((company) =>
					company.methods.some(
						(assignment) => assignment.method === method.name,
					),
				).length;

	return (
		<Page
			title={entry.frontmatter.title}
			description={entry.frontmatter.description}
		>
			<main id="content">
				<section class="method-hero">
					<div class="shell">
						<methodologies.Anchor class="method-breadcrumb">
							Methodology <span aria-hidden="true">/</span>{" "}
							{entry.frontmatter.eyebrow}
						</methodologies.Anchor>
						<div class="method-hero-grid">
							<div>
								<div class="method-kicker">
									<span class="method-status">
										<i aria-hidden="true" />
										{entry.frontmatter.status}
									</span>
									<span>{entry.frontmatter.updated}</span>
								</div>
								<h1>{entry.frontmatter.title}</h1>
							</div>
							<div class="method-abstract">
								<p>{entry.frontmatter.description}</p>
								<dl>
									<div>
										<dt>Reading time</dt>
										<dd>{entry.frontmatter.readTime}</dd>
									</div>
									<div>
										<dt>Applies to</dt>
										<dd>
											{applied} company {applied === 1 ? "model" : "models"}
										</dd>
									</div>
								</dl>
							</div>
						</div>
					</div>
				</section>

				<div class="shell method-layout">
					<aside class="method-toc">
						<p>On this page</p>
						<nav aria-label="Method contents">
							{entry.headings
								.filter((heading) => heading.level === 2 || heading.level === 3)
								.map((heading) => (
									<methodology.Anchor
										class={heading.level === 3 ? "toc-sub" : undefined}
										params={{ method: method.name }}
										hash={heading.id}
									>
										{heading.name}
									</methodology.Anchor>
								))}
							<methodology.Anchor
								params={{ method: method.name }}
								hash="data-sources"
							>
								Data sources and permissions
							</methodology.Anchor>
						</nav>
						<div>
							<span>Method ID</span>
							<strong>{method.name}</strong>
						</div>
					</aside>

					<article class="method-prose prose">
						{Render.html(entry.html)}
						<MethodSources method={method.name} />
					</article>
				</div>

				<section class="shell method-navigation">
					{previous ? (
						<methodology.Anchor params={{ method: previous.name }}>
							<span>Previous method</span>
							<strong>{previous.content.frontmatter.title}</strong>
						</methodology.Anchor>
					) : (
						<methodologies.Anchor>
							<span>All methods</span>
							<strong>Methodology index</strong>
						</methodologies.Anchor>
					)}
					{next ? (
						<methodology.Anchor params={{ method: next.name }}>
							<span>Next method</span>
							<strong>{next.content.frontmatter.title}</strong>
						</methodology.Anchor>
					) : (
						<dashboard.Anchor>
							<span>Applied estimates</span>
							<strong>Company valuations</strong>
						</dashboard.Anchor>
					)}
				</section>
			</main>
		</Page>
	);
});
