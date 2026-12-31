import { Render, Route, type Context, type JSX, type Middleware } from "ovr";
import mathRegular from "katex/dist/fonts/KaTeX_Main-Regular.woff2";
import mathItalic from "katex/dist/fonts/KaTeX_Math-Italic.woff2";
import { skipCache } from "@/server/cache";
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
	getIndexHistory,
	getLatestRun,
	getPreviousValuation,
	getRecordedCompanies,
	getValuationHistory,
	realizedVolatility,
	recordMarketPrices,
	recordValuations,
	sinceRevision,
	type IndexHistory,
	type ValuationObservation,
} from "@/server/history";
import { FirstDayFigure, ReleaseFigure, TargetsFigure } from "@/server/figures";
import { getMethod, methods } from "@/server/methods";
import {
	fetchLadder,
	fetchPastReleases,
	fetchDecidedReleases,
	fetchGpuMarkets,
	fetchIpoDates,
	fetchPastProducts,
	fetchProductMarkets,
	fetchReleaseMarkets,
	fetchTargets,
} from "@/server/polymarket";
import { getMethodProviders } from "@/server/providers";
import { historySources, releaseHistory } from "@/server/release-history";
import {
	compareReleases,
	estimateRelease,
	labs,
	type PastRelease,
	type ReleaseMarket,
	type Release,
} from "@/server/releases";
import { roadmapItems, shipped, type RoadmapItem } from "@/server/roadmap";
import { Timeline, timelineStart } from "@/server/timeline";
import { formatRange, PriceChart } from "@/server/price-chart";
import {
	createForecastTables,
	missingForecasts,
	recordGpuPrices,
	recordReleases,
} from "@/server/forecasts";
import { makers, productHistory } from "@/server/products";
import {
	oddsLean,
	releaseOn,
	scoreDates,
	scoreOdds,
	summarizeDates,
	type DecidedMarket,
} from "@/server/accuracy";
import { MissChart, OddsTable, placeMisses } from "@/server/accuracy-chart";
import {
	eventSlug,
	getGpuOdds,
	getReleaseOdds,
	shiftDay,
	type OddsHistory,
} from "@/server/forecast-history";
import { estimateIpos, type Ipo } from "@/server/ipos";
import {
	earlierGpuPrices,
	forecastGpuPrices,
	formatGpuPrice,
	formatMonth,
} from "@/server/gpu-prices";
import { Facts, Layout, Mark } from "@/server/ui";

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

function Navigation(_: object, c: Context) {
	/** Marks the link to this page, or to the page that it belongs to. */
	const current = (path: string, section = path) => {
		const { pathname } = c.url;
		return pathname === path
			? "page"
			: pathname.startsWith(`${section}/`)
				? "true"
				: undefined;
	};
	return (
		<>
			<home.Anchor>
				<Mark />
				Rai
			</home.Anchor>
			<nav aria-label="Primary navigation">
				<valuations.Anchor aria-current={current("/valuations", "/companies")}>
					Valuations
				</valuations.Anchor>
				<releases.Anchor aria-current={current("/releases")}>
					Releases
				</releases.Anchor>
				<gpus.Anchor aria-current={current("/gpus")}>GPUs</gpus.Anchor>
				<methodologies.Anchor aria-current={current("/methodology")}>
					Methodology
				</methodologies.Anchor>
				<roadmap.Anchor aria-current={current("/roadmap")}>
					Roadmap
				</roadmap.Anchor>
			</nav>
		</>
	);
}

function Page(props: {
	title: string;
	description?: string;
	fonts?: string[];
	entries?: string[];
	children?: JSX.Element;
}) {
	return <Layout {...props} navigation={<Navigation />} />;
}

/** Draws the history charts. */
const historyEntry = "src/client/history/+script.ts";

/** Styles formulas. */
const mathEntry = "src/client/math.css";

/** Loads the catalog, and keeps the response out of the cache if a source failed. */
async function loadCatalog(c: Context) {
	const catalog = await getCatalog();
	if (catalog.incomplete) skipCache(c);
	return catalog;
}

function plural(count: number, singular: string, multiple = `${singular}s`) {
	return count === 1 ? singular : multiple;
}

const roadmapStages: Array<{ id: RoadmapItem["stage"]; title: string }> = [
	{ id: "foundation", title: "Measurement" },
	{ id: "coverage", title: "Coverage" },
	{ id: "instruments", title: "Instruments" },
];

const roadmapStatus = {
	underway: "Underway",
	candidate: "Candidate",
	"permission-gated": "Needs permission",
	concept: "Concept",
};

function expose(headers: Headers) {
	headers.set("Access-Control-Allow-Origin", "*");
}

function isApi(pathname: string) {
	return pathname === "/api" || pathname.startsWith("/api/");
}

/** Answers a request whose route threw before its page started streaming. */
export const errors: Middleware = async (c, next) => {
	try {
		await next();
	} catch (error) {
		console.error(error);

		if (isApi(c.url.pathname)) {
			return c.json({ error: "Something went wrong." }, 500);
		}

		c.res.status = 500;
		// A type the route set before it failed.
		c.res.headers.delete("Content-Type");
		return (
			<Page title="Something went wrong">
				<main id="content">
					<header>
						<h1>Something went wrong</h1>
						<p>This page could not be loaded. Try again in a few minutes.</p>
					</header>
					<home.Anchor>Go to the home page</home.Anchor>
				</main>
			</Page>
		);
	}
};

/** Answers a request that no route did. */
export const notFound: Middleware = async (c, next) => {
	await next();
	if (c.res.body !== undefined || (c.res.status ?? 404) !== 404) return;

	if (isApi(c.url.pathname)) return c.json({ error: "Not found." }, 404);

	c.res.status = 404;
	return (
		<Page title="Page not found">
			<main id="content">
				<header>
					<h1>Page not found</h1>
					<p>There is nothing at this address.</p>
				</header>
				<home.Anchor>Go to the home page</home.Anchor>
			</main>
		</Page>
	);
};

export const home = Route.get("/").use(() => (
	<Page title="Estimates from prediction markets">
		<main id="content">
			<header>
				<h1>Estimates from prediction markets</h1>
				<p>
					People bet on what happens next. Rai turns their odds into values and
					dates.
				</p>
			</header>
			<ul class="list methods">
				<li>
					<valuations.Anchor>
						Private-company valuations
						<small>
							What companies like OpenAI and Stripe may be worth today
						</small>
					</valuations.Anchor>
				</li>
				<li>
					<releases.Anchor>
						AI model and product releases
						<small>
							When the next models from OpenAI and Anthropic, and products like
							Tesla’s Optimus, may ship
						</small>
					</releases.Anchor>
				</li>
				<li>
					<gpus.Anchor>
						GPU rental prices
						<small>
							What renting an AI chip like the Nvidia H100 may cost, by month
						</small>
					</gpus.Anchor>
				</li>
			</ul>
		</main>
	</Page>
));

export const valuations = Route.get("/valuations").use((c) => {
	// Not awaited, so the page starts to arrive while the markets load.
	const catalog = loadCatalog(c).catch((error) => {
		console.error(error);
		skipCache(c);
		return null;
	});
	const history = getIndexHistory().catch((error) => {
		console.error(error);
		skipCache(c);
		return null;
	});
	return (
		<Page
			entries={[historyEntry]}
			title="Private-company valuations"
			description="What private companies like OpenAI and Stripe may be worth today, estimated from prediction-market prices."
		>
			<main id="content" class="wide">
				<header>
					<h1>Valuations</h1>
					<p>
						What private companies may be worth today, estimated from
						prediction-market prices.
					</p>
				</header>
				<div class="columns">
					<div>
						<ValuationIndex catalog={catalog} history={history} />
					</div>
					<div>
						<CompanyList catalog={catalog} />
					</div>
				</div>
				<IpoDates load={loadIpos()} catalog={catalog} />
				<footer>
					<p>
						1D compares each estimate with the last snapshot from an earlier
						day. Companies come and go as their markets open and close.{" "}
						<methodologies.Anchor>
							How values are estimated
						</methodologies.Anchor>
					</p>
					<ArchivedCompanies catalog={catalog} />
				</footer>
			</main>
		</Page>
	);
});

/** Loads when each private company may go public. */
async function loadIpos() {
	const loaded = await fetchIpoDates().catch((error) => {
		console.error(error);
		return null;
	});
	const ipos = estimateIpos(loaded?.contracts ?? []);
	return loaded && ipos.length > 0 ? ipos : null;
}

/** An expected date, or the odds of an IPO by the last deadline. */
function ipoDate(ipo: Ipo) {
	return ipo.median
		? formatDate(ipo.median)
		: `${formatProbability(ipo.lastProbability)} by ${formatDate(ipo.lastDeadline)}`;
}

/** Below this chance, companies are listed together at the end. */
const unlikely = 0.4;

async function IpoDates(
	props: {
		load: ReturnType<typeof loadIpos>;
		catalog: Promise<Catalog | null>;
	},
	c: Context,
) {
	const [ipos, catalog] = await Promise.all([props.load, props.catalog]);
	if (!ipos) {
		skipCache(c);
		return (
			<section id="ipos">
				<h2>IPO dates</h2>
				<p>IPO markets are temporarily unavailable.</p>
			</section>
		);
	}

	const rows = (some: Ipo[]) =>
		some.map((ipo) => {
			const config = catalog ? getCompany(catalog, ipo.slug) : undefined;
			return (
				<OddsDetails name={ipo.name} value={ipoDate(ipo)} estimate={ipo}>
					{config ? (
						<>
							{" "}
							·{" "}
							<company.Anchor params={{ name: config.slug }}>
								Valuation
							</company.Anchor>
						</>
					) : null}
				</OddsDetails>
			);
		});
	const dated = ipos.filter(({ median }) => median);
	const undated = ipos.filter(({ median }) => !median);
	const likely = undated.filter(
		({ lastProbability }) => lastProbability >= unlikely,
	);
	const rest = undated.filter(
		({ lastProbability }) => lastProbability < unlikely,
	);
	return (
		<section id="ipos">
			<h2>IPO dates</h2>
			<p class="muted">
				When private companies may go public. A company gets a date once the
				odds reach 50% and there is more than one deadline to read it from. An
				asterisk marks a wide bid–ask spread, so that one is less reliable.
			</p>
			<div class="columns">
				{dated.length > 0 ? (
					<div>
						<section class="list releases">
							<h3>Expected date</h3>
							<div>{rows(dated)}</div>
						</section>
					</div>
				) : null}
				<div>
					<section class="list releases">
						<h3>Odds only</h3>
						<div>{rows(likely)}</div>
					</section>
					{rest.length > 0 ? (
						<details>
							<summary>
								{rest.length} more under {formatProbability(unlikely)}
							</summary>
							<section class="list releases">
								<div>{rows(rest)}</div>
							</section>
						</details>
					) : null}
				</div>
			</div>
		</section>
	);
}

/** Shows when a company on the board may go public. */
async function CompanyIpo(props: { slug: string }, c: Context) {
	const ipos = await loadIpos();
	if (!ipos) skipCache(c);
	const ipo = ipos?.find(({ slug }) => slug === props.slug);
	if (!ipo) return null;

	return (
		<section>
			<h2>IPO</h2>
			<Facts
				rows={[
					...(ipo.median
						? [["Expected", formatDate(ipo.median)] as [string, string]]
						: []),
					...ipo.contracts.map(
						({ deadline, probability }): [string, string] => [
							`By ${formatDate(deadline)}`,
							formatProbability(probability),
						],
					),
				]}
			/>
			<p class="muted">
				Odds of going public, from{" "}
				<a href={ipo.url} target="_blank" rel="noreferrer">
					Polymarket
				</a>
				. <a href="/valuations#ipos">See all IPO dates</a>
			</p>
		</section>
	);
}

/** The former address of the valuations page. */
export const dashboard = Route.get("/dashboard").use((c) =>
	c.redirect("/valuations", 301),
);

async function ArchivedCompanies(props: { catalog: Promise<Catalog | null> }) {
	const archived = (await props.catalog)?.archived ?? [];
	if (archived.length === 0) return null;

	return (
		<p>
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
			.
		</p>
	);
}

/** The numbers a chart draws, which agents reading the page do not need. */
function ChartData({ value }: { value: unknown }) {
	return Render.raw({
		markup: `<script type="application/json">${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`,
		markdown: "",
	});
}

/** Shown until a chart is drawn. Agents get its description instead. */
function ChartPlaceholder({ label }: { label: string }) {
	return Render.raw({ markup: "<p>Loading chart…</p>", markdown: label });
}

/** Charts every company on the board against the index of all of them. */
async function ValuationIndex(props: {
	catalog: Promise<Catalog | null>;
	history: Promise<IndexHistory | null>;
}) {
	const [catalog, history] = await Promise.all([props.catalog, props.history]);
	const first = history?.dates[0];
	const latest = history?.index.findLast((value) => value != null);
	if (!catalog || !history || !first || latest == null) return null;

	const companies = history.companies.flatMap(({ slug, values }) => {
		const config = getCompany(catalog, slug);
		return config ? { slug, name: config.name, values } : [];
	});
	const chart = "valuation-index-chart";
	const label = `The Rai Index and ${companies.length} companies since ${formatDate(first)}. The index started at 100 and is now ${latest.toFixed(1)}.`;
	return (
		<section>
			<div class="history-chart-panel">
				<div class="toolbar">
					<p data-index-readout>Rai Index {latest.toFixed(1)}</p>
					<div role="group" aria-label="Chart timeframe">
						<button
							type="button"
							aria-controls={chart}
							aria-pressed="false"
							data-history-range="week"
						>
							1W
						</button>
						<button
							type="button"
							aria-controls={chart}
							aria-pressed="true"
							data-history-range="max"
						>
							Max
						</button>
					</div>
				</div>
				<div
					class="history-chart"
					id={chart}
					data-index-history
					role="img"
					aria-label={label}
				>
					<ChartPlaceholder label={label} />
				</div>
				<ChartData value={{ ...history, companies }} />
			</div>
			<p class="muted">
				The bold line is the Rai Index: the average daily change of every
				company, starting at 100. Point at or tap a faint line to see which
				company it is.
			</p>
		</section>
	);
}

async function CompanyList(
	props: { catalog: Promise<Catalog | null> },
	c: Context,
) {
	const catalog = await props.catalog;
	if (!catalog) return <p>Valuations are temporarily unavailable.</p>;

	const rows = await Promise.all(
		catalog.companies.map(async (config) => {
			const [{ value: board }, previous] = await Promise.all([
				resolveBoard(config),
				loadPrevious(config.id, c),
			]);
			return {
				config,
				value: board?.estimate.value ?? config.last?.value,
				change: board ? dailyChange(board.estimate.value, previous) : null,
				note: board
					? board.failed > 0
						? "partial estimate"
						: ipoOnly(config)
							? "IPO odds only"
							: null
					: config.last
						? `as of ${formatDate(config.last.observedAt)}`
						: "unavailable",
			};
		}),
	);
	rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

	return (
		<ul class="list companies">
			<li aria-hidden="true">
				<span>Company</span>
				<span>Sector</span>
				<span>1D</span>
				<span>Value</span>
			</li>
			{rows.map(({ config, value, change, note }) => (
				<li>
					<company.Anchor params={{ name: config.slug }}>
						<span>
							{config.name} {note ? <small>{note}</small> : null}
						</span>{" "}
						<span>{config.sector}</span> <span>{change ?? "—"}</span>{" "}
						<span>{value == null ? "—" : formatMoney(value, true)}</span>
					</company.Anchor>
				</li>
			))}
		</ul>
	);
}

/** The page around the three views of releases. */
function ReleasesPage(props: {
	title: string;
	description: string;
	children: JSX.Element;
}) {
	return (
		<Page title={props.title} description={props.description}>
			<main id="content" class="wide">
				<header>
					<h1>Releases</h1>
					<p>
						When the next AI models and products may ship, estimated from
						prediction-market prices.
					</p>
				</header>
				<ReleaseTabs />
				{props.children}
			</main>
		</Page>
	);
}

function ReleaseTabs(_: object, c: Context) {
	const current = (path: string) =>
		c.url.pathname === path ? "page" : undefined;
	return (
		<>
			<nav class="toolbar tabs" aria-label="Releases">
				<releases.Anchor aria-current={current("/releases")}>
					Chart
				</releases.Anchor>{" "}
				<releaseList.Anchor aria-current={current("/releases/list")}>
					List
				</releaseList.Anchor>{" "}
				<accuracy.Anchor aria-current={current("/releases/accuracy")}>
					Accuracy
				</accuracy.Anchor>
			</nav>
			{/* Browsers that can will load a tab as soon as it is pointed at. */}
			{Render.raw({
				markup: `<script type="speculationrules">${JSON.stringify({
					prefetch: [
						{
							where: { selector_matches: ".tabs a:not([aria-current])" },
							eagerness: "moderate",
						},
					],
				})}</script>`,
				markdown: "",
			})}
		</>
	);
}

/** Says which way the odds have been wrong so far, from the latest scores. */
async function ReleaseCaution(_: object, c: Context) {
	const loaded = await loadDecided(c);
	const lean = loaded
		? oddsLean(
				scoreOdds(
					...loaded,
					leads[0]!.days,
					new Date().toISOString().slice(0, 10),
				),
			)
		: null;
	return (
		<p class="muted">
			{lean === "neither"
				? "So far, these odds have been about right. "
				: lean
					? `So far, AI models have shipped ${lean} than these odds implied. `
					: ""}
			<accuracy.Anchor>See how accurate past odds were</accuracy.Anchor>
		</p>
	);
}

function ReleaseNotes() {
	return (
		<footer>
			<p>
				The date is when the market’s odds of a release reach 50%.{" "}
				<methodology.Anchor
					params={{ method: "prediction-market-release-dates" }}
				>
					How dates are estimated
				</methodology.Anchor>
			</p>
			<p>
				+ That version or any higher one counts. * Wide bid–ask spread, so the
				date is less reliable.
			</p>
		</footer>
	);
}

/** Loads past releases, or only those kept in the code if markets are down. */
function loadPastReleases(c: Context) {
	return fetchPastReleases(timelineStart()).catch((error) => {
		console.error(error);
		skipCache(c);
		return releaseHistory;
	});
}

export const releases = Route.get("/releases").use((c) => (
	<ReleasesPage
		title="AI model and product release dates"
		description="Expected release dates for the next AI models from Anthropic, OpenAI, Google, SpaceXAI, Meta, and other labs, and for products such as Tesla’s Optimus, derived from prediction-market prices."
	>
		<div class="view">
			<ReleaseCaution />
			<ReleaseTimeline
				upcoming={loadReleases(c)}
				past={loadPastReleases(c)}
				products={loadProducts(c)}
				pastProducts={loadPastProducts(c)}
			/>
		</div>
		<ReleaseNotes />
	</ReleasesPage>
));

export const releaseList = Route.get("/releases/list").use((c) => (
	<ReleasesPage
		title="List of AI model and product release dates"
		description="The next AI models and products in order of expected release, with the odds by each deadline, and past releases since January 2026."
	>
		<div class="view">
			<ReleaseCaution />
			<ReleaseList
				models={loadReleases(c)}
				products={loadProducts(c)}
				history={loadReleaseOdds(c)}
			/>
			<PastReleases
				models={loadPastReleases(c)}
				products={loadPastProducts(c)}
			/>
		</div>
		<ReleaseNotes />
	</ReleasesPage>
));

/** Loads the past odds of every model, or nothing if they cannot be read. */
function loadReleaseOdds(c: Context) {
	return getReleaseOdds().catch((error) => {
		console.error(error);
		skipCache(c);
		return null;
	});
}

/** Puts the estimates in order of date and names those without odds yet. */
function sortReleases(loaded: { markets: ReleaseMarket[]; fetchedAt: string }) {
	const estimates = loaded.markets.map((market) => ({
		market,
		release: estimateRelease(market),
	}));
	return {
		releases: estimates
			.flatMap(({ release }) => release ?? [])
			.sort(compareReleases),
		waiting: estimates.flatMap(({ market, release }) =>
			!release && market.waiting ? market : [],
		),
		fetchedAt: loaded.fetchedAt,
	};
}

type Upcoming = ReturnType<typeof sortReleases>;

/** Loads every open model release estimate in order, or null on failure. */
async function loadReleases(c: Context): Promise<Upcoming | null> {
	const loaded = await fetchReleaseMarkets().catch((error) => {
		console.error(error);
		return null;
	});
	const upcoming = loaded ? sortReleases(loaded) : null;
	if (upcoming && upcoming.releases.length > 0) return upcoming;
	skipCache(c);
	return null;
}

/** Loads every open product release estimate in order, or null on failure. */
async function loadProducts(c: Context): Promise<Upcoming | null> {
	return fetchProductMarkets().then(sortReleases, (error) => {
		console.error(error);
		skipCache(c);
		return null;
	});
}

/** Loads past products, or only those kept in the code if markets are down. */
function loadPastProducts(c: Context) {
	return fetchPastProducts(timelineStart()).catch((error) => {
		console.error(error);
		skipCache(c);
		return productHistory;
	});
}

async function ReleaseTimeline(props: {
	upcoming: Promise<Upcoming | null>;
	past: Promise<PastRelease[]>;
	products: Promise<Upcoming | null>;
	pastProducts: Promise<PastRelease[]>;
}) {
	const [upcoming, past, products, pastProducts] = await Promise.all([
		props.upcoming,
		props.past,
		props.products,
		props.pastProducts,
	]);
	return (
		<Timeline
			past={past}
			upcoming={upcoming?.releases ?? []}
			products={{ past: pastProducts, upcoming: products?.releases ?? [] }}
		/>
	);
}

/** The lab or company behind a release. */
function labName(slug: string) {
	return [...labs, ...makers].find((lab) => lab.slug === slug)?.name ?? "";
}

async function PastReleases(props: {
	models: Promise<PastRelease[]>;
	products: Promise<PastRelease[]>;
}) {
	const past = (await Promise.all([props.models, props.products]))
		.flat()
		.sort((a, b) => b.date.localeCompare(a.date));
	if (past.length === 0) return null;

	return (
		<section>
			<details>
				<summary>Past releases</summary>
				<div class="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Release</th>
								<th>From</th>
								<th>Date</th>
							</tr>
						</thead>
						<tbody>
							{past.map(({ name, lab, date }) => (
								<tr>
									<td>{name}</td>
									<td>{labName(lab)}</td>
									<td>{formatDate(date)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<p class="muted">
					Most model dates are from the release notes of{" "}
					{historySources.map(({ name, url }, i) => (
						<>
							{i === 0 ? "" : i === historySources.length - 1 ? ", and " : ", "}
							<a href={url}>{name}</a>
						</>
					))}
					. The rest are from Wikipedia and news reports. Products and new
					models are added from Polymarket, sometimes a day or so after the
					launch.
				</p>
			</details>
		</section>
	);
}

/** Lists what is next for a company that is also an AI lab. */
async function UpcomingModels(props: { slug: string }, c: Context) {
	if (!labs.some(({ slug }) => slug === props.slug)) return null;
	const loaded = await loadReleases(c);
	const dated = (loaded?.releases ?? []).filter(
		({ lab, median }) => lab === props.slug && median,
	);
	if (dated.length === 0) return null;

	return (
		<section>
			<h2>Upcoming models</h2>
			<dl>
				{dated.map((release) => (
					<div>
						<dt>{release.name}</dt>
						<dd>{releaseDate(release)}</dd>
					</div>
				))}
			</dl>
			<p class="muted">
				Expected dates from prediction markets.{" "}
				<releases.Anchor>See all AI model releases</releases.Anchor>
			</p>
		</section>
	);
}

async function ReleaseList(props: {
	models: Promise<Upcoming | null>;
	products: Promise<Upcoming | null>;
	history: ReturnType<typeof loadReleaseOdds>;
}) {
	const [models, products, history] = await Promise.all([
		props.models,
		props.products,
		props.history,
	]);
	const updated = (models ?? products)?.fetchedAt;
	return (
		<>
			<ReleaseSection title="AI models" upcoming={models} history={history} />
			<ReleaseSection title="Products" upcoming={products} history={history} />
			{updated ? (
				<p class="muted">
					Open a release for its odds. Updated {formatDateTime(updated)}.
				</p>
			) : null}
		</>
	);
}

/** Releases with a date by month, beside those without one. */
function ReleaseSection(props: {
	title: string;
	upcoming: Upcoming | null;
	history: OddsHistory | null;
}) {
	const { title, upcoming, history } = props;
	const id = title.toLowerCase().replaceAll(" ", "-");
	if (!upcoming) {
		return (
			<section id={id}>
				<h2>{title}</h2>
				<p>These markets are temporarily unavailable.</p>
			</section>
		);
	}

	const { releases: all, waiting } = upcoming;
	if (all.length + waiting.length === 0) return null;
	const columns = [true, false]
		.map((dated) => all.filter(({ median }) => (median != null) === dated))
		.filter((some) => some.length > 0);
	return (
		<section id={id}>
			<h2>{title}</h2>
			<div class="columns">
				{columns.map((some) => (
					<div>
						{[...Map.groupBy(some, releaseMonth)].map(([month, all]) => (
							<section class="list releases">
								<h3>{month}</h3>
								<div>
									{all.map((release) => (
										<ReleaseEstimate release={release} history={history} />
									))}
								</div>
							</section>
						))}
					</div>
				))}
			</div>
			{waiting.length > 0 ? (
				<p class="muted">
					New markets without real odds yet:{" "}
					{waiting.map(({ name, url }, i) => (
						<>
							{i > 0 ? ", " : ""}
							<a href={url} target="_blank" rel="noreferrer">
								{name}
							</a>
						</>
					))}
					.
				</p>
			) : null}
		</section>
	);
}

function releaseMonth(release: Release) {
	return release.median
		? new Date(release.median).toLocaleDateString("en-US", {
				month: "short",
				year: "numeric",
				timeZone: "UTC",
			})
		: "No date yet";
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

/** Says what the expected date was before, if the market is that old. */
function earlierDates(release: Release, history: OddsHistory | null) {
	if (!history) return null;
	const today = new Date().toISOString().slice(0, 10);
	const model = { ...release, slug: eventSlug(release.url) };
	const dates = [
		{ days: 7, ago: "a week ago" },
		{ days: 30, ago: "a month ago" },
	].flatMap(({ days, ago }) => {
		const before = releaseOn(history, model, shiftDay(today, -days));
		return before ? `${releaseDate(before)} ${ago}` : [];
	});
	return dates.length > 0 ? `The estimate was ${dates.join(" and ")}.` : null;
}

function ReleaseEstimate(props: {
	release: Release;
	history: OddsHistory | null;
}) {
	const { release } = props;
	const lab = labName(release.lab);
	const earlier = earlierDates(release, props.history);
	return (
		<OddsDetails
			name={release.name}
			note={release.name.includes(lab) ? undefined : lab}
			value={releaseDate(release)}
			estimate={release}
		>
			{earlier ? (
				<>
					<br />
					{earlier}
				</>
			) : null}
		</OddsDetails>
	);
}

/** One line that opens to the odds by each deadline. */
function OddsDetails(props: {
	name: string;
	note?: string;
	value: string;
	estimate: Release;
	children?: JSX.Element;
}) {
	const { name, note, value, estimate } = props;
	return (
		<details>
			<summary>
				<span>
					{name} {note ? <small>{note}</small> : null}
				</span>
				<span>
					{value}
					{estimate.contracts.some(wide) ? (
						<span title="Wide bid–ask spread">*</span>
					) : null}
				</span>
			</summary>
			<Facts
				rows={estimate.contracts.map((contract): [string, string] => [
					`By ${formatDate(contract.deadline)}`,
					formatProbability(contract.probability),
				])}
			/>
			<p class="muted">
				{releaseWindow(estimate)} · {compactDollars.format(estimate.volume)}{" "}
				traded ·{" "}
				<a href={estimate.url} target="_blank" rel="noreferrer">
					Polymarket
				</a>
				{props.children}
			</p>
		</details>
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

function ArchivedCompanyPage(props: {
	config: ArchivedCompany;
	history: History;
}) {
	const { config, history } = props;
	return (
		<Page
			title={`${config.name} valuation history`}
			description={config.description}
			entries={[historyEntry]}
		>
			<main id="content">
				<header>
					<h1>{config.name}</h1>
					<p>
						{config.sector} · {config.reason}
					</p>
				</header>
				<p>{config.description}</p>
				<CompanyValuationHistory config={config} history={history} />
				<UpcomingModels slug={config.slug} />
			</main>
		</Page>
	);
}

export const company = Route.get("/companies/:name").use(async (c) => {
	// A company's id is its slug, so its history can load beside the catalog,
	// which decides whether the page exists.
	const history = loadHistory(c.params.name, c);
	const previous = loadPrevious(c.params.name, c);
	const catalog = await loadCatalog(c);
	const archived = getArchivedCompany(catalog, c.params.name);
	if (archived) {
		return <ArchivedCompanyPage config={archived} history={history} />;
	}

	const config = getCompany(catalog, c.params.name);
	if (!config) {
		c.res.status = 404;
		return (
			<Page title="Company not found">
				<main id="content">
					<h1>Rai does not cover this company.</h1>
					<valuations.Anchor>View all companies</valuations.Anchor>
				</main>
			</Page>
		);
	}

	const view = c.url.searchParams.get("view");
	if (view) {
		c.res.status = 404;
		return (
			<Page title="View not found">
				<main id="content">
					<h1>This company view does not exist.</h1>
					<company.Anchor params={{ name: config.slug }}>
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
					<main id="content">
						<h1>This method is not assigned to the company.</h1>
						<company.Anchor params={{ name: config.slug }}>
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
			entries={[historyEntry]}
		>
			<main id="content">
				<header>
					<h1>{config.name}</h1>
					<p>{config.sector}</p>
				</header>
				<section>
					<CompanyValuation config={config} load={load} previous={previous} />
				</section>
				<CompanyValuationHistory config={config} history={history} />
				<CompanyIpo slug={config.slug} />
				<UpcomingModels slug={config.slug} />
				<CompanyMethods config={config} load={load} />
			</main>
		</Page>
	);
});

export const api = Route.get("/api").use((c) => {
	expose(c.res.headers);
	return c.json({
		name: "Rai API",
		description:
			"Estimates from public prediction-market data. The API covers private-company valuations; release dates are on the site only.",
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

export const apiCompanies = Route.get("/api/companies").use(async (c) => {
	expose(c.res.headers);
	const { companies } = await loadCatalog(c);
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

export const apiCompany = Route.get("/api/companies/:name").use(async (c) => {
	expose(c.res.headers);
	const catalog = await loadCatalog(c);
	const config = getCompany(catalog, c.params.name);
	if (!config) {
		const archived = getArchivedCompany(catalog, c.params.name);
		return archived
			? c.json({ error: archived.description }, 410)
			: c.json({ error: "Company not found." }, 404);
	}

	try {
		const { estimate, failed, fetchedAt, loaded } = await loadBoard(config);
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
).use(async (c) => {
	expose(c.res.headers);
	const config = getCompany(await loadCatalog(c), c.params.name);
	const method = config ? getCompanyMethod(config, c.params.method) : undefined;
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
});

async function loadBoard(config: Company) {
	const results = await Promise.all(
		config.methods.map(async (method) => {
			try {
				return await loadMethod(config, method, false);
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
						const result = await loadBoard(config);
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
).use(async (c) => {
	c.res.headers.set("Cache-Control", "private, no-store");
	const secret = process.env.CRON_SECRET;
	if (!secret) {
		return c.json({ error: "CRON_SECRET is not configured." }, 503);
	}
	if (c.req.headers.get("authorization") !== `Bearer ${secret}`) {
		return c.json({ error: "Unauthorized." }, 401);
	}

	const observedAt = new Date();
	const [{ observations, failures }, prices, forecasts] = await Promise.all([
		collectValuations(),
		fetchQqq().catch(() => null),
		saveForecasts(observedAt),
	]);
	if (observations.length === 0) {
		return c.json(
			{
				error: "No company valuations were available for this run.",
				forecasts,
			},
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
			forecasts,
		});
	} catch {
		return c.json(
			{ error: "The valuation snapshot could not be stored.", forecasts },
			500,
		);
	}
});

/**
 * Saves the day's release dates and GPU prices. They and the valuations do not
 * depend on each other, so a failure of one leaves the others in place.
 */
async function saveForecasts(observedAt: Date) {
	const tables = createForecastTables();
	const [releases, gpuPrices] = await Promise.all(
		[
			async () => {
				const [{ markets }, products] = await Promise.all([
					fetchReleaseMarkets(),
					// The models are saved even if the products are not available.
					fetchProductMarkets().catch((error) => {
						console.error(error);
						return { markets: [] };
					}),
					tables,
				]);
				if (markets.length === 0) throw new Error("No models were available.");
				return recordReleases([...markets, ...products.markets], observedAt);
			},
			async () => {
				const [{ markets }] = await Promise.all([fetchGpuMarkets(), tables]);
				return recordGpuPrices(markets, observedAt);
			},
		].map((save) =>
			save().then(
				(inserted) => ({ stored: true, inserted }),
				(error) => {
					console.error(error);
					return { stored: false, inserted: 0 };
				},
			),
		),
	);
	return { releases, gpuPrices };
}

async function resolveBoard(config: Company) {
	try {
		return { value: await loadBoard(config), error: null };
	} catch (error) {
		return { value: null, error };
	}
}

/** Whether only IPO odds, and no current-value market, support the estimate. */
function ipoOnly(config: Company) {
	return (
		config.methods.length > 0 &&
		config.methods.every(({ id }) => id === "ipo-ladder")
	);
}

function dailyChange(
	current: number,
	previous: Awaited<ReturnType<typeof getPreviousValuation>>,
) {
	return previous && previous.value > 0
		? formatPercentChange(current / previous.value - 1)
		: null;
}

/** Loads the estimate a company's daily change is measured from. */
function loadPrevious(id: string, c: Context) {
	return getPreviousValuation(id).catch(() => {
		skipCache(c);
		return undefined;
	});
}

function loadHistory(id: string, c: Context) {
	return getValuationHistory(id).catch(() => {
		skipCache(c);
		return null;
	});
}

type History = ReturnType<typeof loadHistory>;

async function CompanyValuation(props: {
	config: Company;
	load: ReturnType<typeof resolveBoard>;
	previous: ReturnType<typeof loadPrevious>;
}) {
	const { name, last } = props.config;
	const [{ value: board }, previous] = await Promise.all([
		props.load,
		props.previous,
	]);
	if (!board) {
		return last ? (
			<>
				<p class="value">{formatMoney(last.value, true)}</p>
				<p>
					From {formatDateTime(last.observedAt)}. No usable market is available
					right now. If none returns within {graceDays} days of that estimate,
					Rai will stop estimating {name}.
				</p>
			</>
		) : (
			<p>The current valuation is temporarily unavailable.</p>
		);
	}

	const { estimate, failed, fetchedAt } = board;
	const change = dailyChange(estimate.value, previous);
	return (
		<>
			<p class="value">
				{formatMoney(estimate.value, true)}{" "}
				{change ? <small>{change} 1D</small> : null}
			</p>
			<p>
				{ipoOnly(props.config)
					? `A lower-confidence estimate based only on what ${name} may be worth after an IPO. Companies tend to go public when they are doing well, so it probably reads high.`
					: estimate.methods === 1
						? `What ${name} may be worth today, estimated from prediction-market prices.`
						: `What ${name} may be worth today, combining ${estimate.methods} estimates from prediction-market prices. They range from ${formatMoney(estimate.low, true)} to ${formatMoney(estimate.high, true)}.`}
				{failed > 0
					? ` ${failed} other ${plural(failed, "method is", "methods are")} unavailable right now.`
					: ""}
			</p>
			{fetchedAt ? (
				<p class="muted">Updated {formatDateTime(fetchedAt)}.</p>
			) : null}
		</>
	);
}

async function CompanyValuationHistory(props: {
	config: Pick<Company, "id" | "slug" | "name">;
	history: History;
}) {
	const history = await props.history;
	const first = history?.[0];
	const latest = history?.at(-1);
	if (!history || !first || !latest) {
		return (
			<section>
				<h2>History</h2>
				<p>
					{history
						? "Daily tracking starts with the next snapshot."
						: "Past estimates are temporarily unavailable."}
				</p>
			</section>
		);
	}

	const volatility = realizedVolatility(sinceRevision(history));
	const revision = history.find((point, i) => point.revised && i > 0);
	const chart = `valuation-history-chart-${props.config.slug}`;
	const label = `${props.config.name} valuation history across ${history.length} daily ${plural(history.length, "observation")}, with valuation and normalized Rai Index and QQQ performance views, from ${formatDateTime(first.observedAt)} through ${formatDateTime(latest.observedAt)}.`;

	return (
		<section>
			<h2>History</h2>
			<div class="history-chart-panel">
				<div class="toolbar">
					<div role="group" aria-label="Chart view">
						<button
							type="button"
							aria-controls={chart}
							aria-pressed="true"
							data-history-view="valuation"
						>
							Valuation
						</button>
						<button
							type="button"
							aria-controls={chart}
							aria-pressed="false"
							data-history-view="performance"
						>
							Performance
						</button>
					</div>
					<div role="group" aria-label="Chart timeframe">
						<button
							type="button"
							aria-controls={chart}
							aria-pressed="false"
							data-history-range="week"
						>
							1W
						</button>
						<button
							type="button"
							aria-controls={chart}
							aria-pressed="true"
							data-history-range="max"
						>
							Max
						</button>
					</div>
				</div>
				<div
					class="history-chart"
					id={chart}
					data-valuation-history
					data-history-company={props.config.name}
					role="img"
					aria-label={label}
				>
					<ChartPlaceholder label={label} />
				</div>
				<ChartData value={history} />
			</div>
			<p class="muted">
				{history.length} daily {plural(history.length, "observation")} since{" "}
				{formatDate(first.observedAt)}.{" "}
				{volatility
					? `Annualized volatility is ${formatProbability(volatility.value)} over ${volatility.days} days.`
					: "Volatility needs 8 daily observations."}
				{revision
					? ` Rai changed its methods on ${formatDate(revision.observedAt)}, so values before and after are not directly comparable. The performance view, Rai Index, daily change, and volatility leave out that jump.`
					: ""}
			</p>
			<details>
				<summary>Recorded values</summary>
				<div class="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Observed</th>
								<th>Estimate</th>
								<th>Range</th>
								<th>Methods</th>
							</tr>
						</thead>
						<tbody>
							{history.toReversed().map((point) => (
								<tr>
									<td>{formatDateTime(point.observedAt)}</td>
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
			<details>
				<summary>How history is calculated</summary>
				<div class="prose">
					<p>
						The performance view sets each series to 100 at its first
						observation in the selected timeframe. The Rai Index compounds the
						equal-weighted daily returns of every other company available in
						consecutive snapshots. It excludes the company being viewed.
					</p>
					<p>
						QQQ is the Invesco QQQ ETF, used as a public-market technology
						benchmark. Rai stores the raw daily close from{" "}
						<a
							href="https://www.alphavantage.co/documentation/#daily"
							target="_blank"
							rel="noreferrer"
						>
							Alpha Vantage
						</a>
						, and non-trading days carry the latest prior close. This compares
						prices, not dividend-adjusted total returns.
					</p>
					<p>
						Volatility is the annualized sample standard deviation of daily
						logarithmic changes over the latest 30 days. It describes movement
						in Rai’s estimate, not the risk of a traded security.
					</p>
				</div>
			</details>
		</section>
	);
}

async function CompanyMethods(props: {
	config: Company;
	load: ReturnType<typeof resolveBoard>;
}) {
	const { value: board } = await props.load;
	if (!board) return null;

	return (
		<>
			{methodWeights(board.loaded).map(({ value, weight }) => (
				<section id={value.method.id}>
					<h2>
						{methodTitle(value.method)}
						{board.loaded.length > 1 ? (
							<small>
								{formatMoney(valuationValue(value), true)} ·{" "}
								{formatProbability(weight)} of the estimate
							</small>
						) : null}
					</h2>
					{value.kind === "threshold" ? (
						<ThresholdAnalysis config={props.config} value={value} />
					) : (
						<IpoAnalysis config={props.config} value={value} />
					)}
					<p class="muted">
						<methodology.Anchor params={{ method: value.method.method }}>
							Read methodology
						</methodology.Anchor>{" "}
						·{" "}
						<apiCalculation.Anchor
							params={{ name: props.config.slug, method: value.method.id }}
							target="_blank"
						>
							View API response
						</apiCalculation.Anchor>
					</p>
				</section>
			))}
			<p class="muted">
				This is not an ownership interest in {props.config.name}, an offer to
				buy or sell securities, or investment advice.
			</p>
		</>
	);
}

function BidAsk({ quote }: { quote: Pick<Quote, "bid" | "ask"> }) {
	return (
		<>
			{quote.bid == null ? "—" : formatProbability(quote.bid)} /{" "}
			{quote.ask == null ? "—" : formatProbability(quote.ask)}
			{wide(quote) ? "*" : ""}
		</>
	);
}

/** Explains the marks and age of the quotes in the table above it. */
function QuoteNotes({ quotes }: { quotes: Quote[] }) {
	const old = quotes.filter(stale).length;
	const fetchedAt = quotes[0]?.fetchedAt;
	return (
		<p class="muted">
			{fetchedAt ? `Polymarket quotes from ${formatDateTime(fetchedAt)}. ` : ""}
			{quotes.some(wide)
				? "* Spread over 10 points, so Rai uses the last trade when there is one. "
				: ""}
			{old > 0
				? `${old} of ${quotes.length} records had not been updated for a day when Rai fetched them.`
				: ""}
		</p>
	);
}

function volume(value: number | null) {
	return value == null ? "—" : compactDollars.format(value);
}

function IpoAnalysis(props: {
	config: Company;
	value: Extract<LoadedMethod, { kind: "ipo" }>;
}) {
	const { current, assumptions } = props.value;
	const privateValue = assumptions.noIpoCurrentValue;
	const vary = (change: Partial<Assumptions>) =>
		formatMoney(
			calculate(current.outcomes, { ...assumptions, ...change })
				.presentImpliedValue,
			true,
		);

	return (
		<>
			<p>
				Uses the odds of each first-day market value if {props.config.name} goes
				public by {formatDate(assumptions.expectedDate)}, discounted to today.
			</p>
			<Facts
				rows={[
					["Chance of an IPO", formatProbability(current.ipoProbability)],
					["Value at an IPO", formatMoney(current.conditionalIpoValue, true)],
					[
						"Discounted to today",
						formatMoney(current.discountedIpoValue, true),
					],
					[
						"Value without an IPO",
						privateValue == null
							? "No market"
							: formatMoney(privateValue, true),
					],
				]}
			/>
			<details>
				<summary>Market prices</summary>{" "}
				<div class="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Outcome</th>
								<th>Price</th>
								<th>Adjusted</th>
								<th>Bid / ask</th>
								<th>Counted as</th>
								<th>Traded</th>
							</tr>
						</thead>
						<tbody>
							{current.outcomes.map((outcome) => (
								<tr>
									<td>
										<a
											href={outcome.sourceUrl}
											target="_blank"
											rel="noreferrer"
										>
											{outcome.label}
										</a>
									</td>
									<td>{formatProbability(outcome.rawProbability)}</td>
									<td>{formatProbability(outcome.normalizedProbability)}</td>
									<td>
										<BidAsk quote={outcome} />
									</td>
									<td>
										{outcome.representativeValue == null
											? "—"
											: formatMoney(outcome.representativeValue)}
									</td>
									<td>{volume(outcome.volume)}</td>
								</tr>
							))}
						</tbody>
						<tfoot>
							<tr>
								<td>Total</td>
								<td>{formatProbability(current.rawProbabilitySum)}</td>
								<td>{formatProbability(1)}</td>
								<td />
								<td />
								<td />
							</tr>
						</tfoot>
					</table>
				</div>
				<QuoteNotes quotes={current.outcomes} />
			</details>{" "}
			<details>
				<summary>Calculation</summary>
				<div class="prose">
					<ol>
						<li>
							Divide each price by the{" "}
							{formatProbability(current.rawProbabilitySum)} total, so the
							outcomes add up to 100%. The gap comes from spreads and uneven
							trading, not a Polymarket fee.
						</li>
						<li>
							Average the bracket values by their adjusted odds, assuming an
							IPO: {formatMoney(current.conditionalIpoValue, true)}.
						</li>
						<li>
							Discount that by {formatProbability(assumptions.discountRate)} a
							year for {current.years.toFixed(2)} years:{" "}
							{formatMoney(current.discountedIpoValue, true)}.
						</li>
						<li>
							{privateValue == null
								? "Use that value alone. No market tracks the current private value, so the chance of no IPO is left out."
								: `Combine it with the ${formatMoney(privateValue, true)} valuation-targets estimate, using the odds of each: ${formatMoney(current.presentImpliedValue, true)}.`}
						</li>
					</ol>
					<p>
						Closed brackets use their midpoint. The lowest uses 75% of its upper
						limit and the highest uses 120% of its lower limit.
					</p>
				</div>
			</details>
			<details>
				<summary>If the assumptions change</summary>
				<Facts
					rows={[
						...[0.5, 2].map((factor): [string, string] => {
							const discountRate = assumptions.discountRate * factor;
							return [
								`${formatProbability(discountRate)} discount rate`,
								vary({ discountRate }),
							];
						}),
						...(privateValue == null
							? []
							: [0.75, 1.25].map((factor): [string, string] => {
									const noIpoCurrentValue = privateValue * factor;
									return [
										`${formatMoney(noIpoCurrentValue, true)} without an IPO`,
										vary({ noIpoCurrentValue }),
									];
								})),
					]}
				/>
			</details>
			<details>
				<summary>Limitations</summary>
				<div class="prose">
					<p>
						Prices may be illiquid, stale, or distorted, and open-ended brackets
						require judgment. First-day market capitalization is not intrinsic
						value. This method does not account for future dilution, capital
						raised, or operating fundamentals.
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
	const { current, method } = props.value;
	const poor = (threshold: (typeof current.thresholds)[number]) =>
		Math.abs(threshold.rawProbability - threshold.fittedProbability) > 0.1;

	return (
		<>
			<p>
				Finds the value that best explains the odds of {props.config.name}{" "}
				rising or falling to each target before its deadline.
			</p>
			<Facts
				rows={[
					["Estimate", formatMoney(current.value, true)],
					[
						"Best-fitting range",
						`${formatMoney(current.low, true)}–${formatMoney(current.high, true)}`,
					],
					["Nearest target below", formatMoney(current.lower)],
					["Nearest target above", formatMoney(current.upper)],
				]}
			/>
			<details>
				<summary>Market prices</summary>{" "}
				{[...Map.groupBy(current.thresholds, ({ deadline }) => deadline)].map(
					([deadline, thresholds]) => (
						<div class="table-wrap">
							<table>
								<thead>
									<tr>
										<th>By {formatDate(deadline)}</th>
										<th>Price</th>
										<th>Fitted</th>
										<th>Bid / ask</th>
										<th>Traded</th>
									</tr>
								</thead>
								<tbody>
									{thresholds.map((threshold) => (
										<tr>
											<td>
												<a
													href={threshold.sourceUrl}
													target="_blank"
													rel="noreferrer"
												>
													{threshold.label}
												</a>
											</td>
											<td>{formatProbability(threshold.rawProbability)}</td>
											<td>
												{formatProbability(threshold.fittedProbability)}
												{poor(threshold) ? "†" : ""}
											</td>
											<td>
												<BidAsk quote={threshold} />
											</td>
											<td>{volume(threshold.volume)}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					),
				)}
				<QuoteNotes quotes={current.thresholds} />
				{current.thresholds.some(poor) ? (
					<p class="muted">
						† The estimate explains this price poorly. They differ by more than
						10 points.
					</p>
				) : null}
			</details>{" "}
			<details>
				<summary>Calculation</summary>
				<div class="prose">
					<p>
						A target close to today’s value is likely to be reached, and a
						distant one is not. The prices on both sides show where the value
						sits now.
					</p>
					<ol>
						<li>
							Take the {current.thresholds.length} targets that are still open.
						</li>
						<li>
							The value must lie between the nearest targets,{" "}
							{formatMoney(current.lower)} and {formatMoney(current.upper)}.
						</li>
						<li>
							Score every value in that range by comparing the prices with the
							chance that a random walk touches each target. Wide quotes count
							for less.
						</li>
						<li>
							Average the values by score: {formatMoney(current.value, true)}.
							The middle 80% runs from {formatMoney(current.low, true)} to{" "}
							{formatMoney(current.high, true)}.
						</li>
					</ol>
				</div>
			</details>
			<details>
				<summary>Limitations</summary>
				<div class="prose">
					<p>
						The markets resolve on valuations reported by Nasdaq Private Market,
						or on public market value after a listing. These can differ from a
						funding round or an IPO price. Thin markets move this estimate
						easily, and the random walk ignores sudden jumps such as a new
						round.{" "}
						<a
							href={method.data.events[0]?.url}
							target="_blank"
							rel="noreferrer"
						>
							Read the source rules
						</a>
						.
					</p>
				</div>
			</details>
		</>
	);
}

function MethodSources(props: { method: string }) {
	return (
		<section id="data-sources">
			<h2>Data sources</h2>
			{getMethodProviders(props.method).map((provider) => (
				<p>
					{provider.name}. {provider.description} {provider.notice}{" "}
					<a href={provider.website} target="_blank" rel="noreferrer">
						Website
					</a>
					,{" "}
					<a href={provider.docs} target="_blank" rel="noreferrer">
						documentation
					</a>
					,{" "}
					<a href={provider.terms} target="_blank" rel="noreferrer">
						terms
					</a>
					.
				</p>
			))}
		</section>
	);
}

export const gpus = Route.get("/gpus").use((c) => {
	// Not awaited, so the page starts to arrive while the markets load.
	const load = loadGpuPrices(c);
	return (
		<Page
			title="GPU rental prices"
			description="What it may cost to rent an Nvidia H100, H200, B200, or B300 in the coming months, estimated from prediction-market prices."
		>
			<main id="content" class="wide">
				<header>
					<h1>GPU rental prices</h1>
					<p>
						What an hour on an AI chip may cost, estimated from
						prediction-market prices.
					</p>
				</header>
				<GpuPrices load={load} />
				<footer>
					<p>
						Each price is the average for a month, for one GPU for one hour. The
						average is as likely to be above it as below.{" "}
						<methodology.Anchor
							params={{ method: "prediction-market-gpu-prices" }}
						>
							How prices are estimated
						</methodology.Anchor>
					</p>
					<p>
						Markets settle on the{" "}
						<a href="https://data.ornn.com" target="_blank" rel="noreferrer">
							Ornn Compute Price Index
						</a>
						, which also has today’s prices.
					</p>
				</footer>
			</main>
		</Page>
	);
});

async function loadGpuPrices(c: Context) {
	const [loaded, history] = await Promise.all([
		fetchGpuMarkets().catch((error) => {
			console.error(error);
			return null;
		}),
		getGpuOdds().catch((error) => {
			console.error(error);
			skipCache(c);
			return null;
		}),
	]);
	const markets = loaded?.markets ?? [];
	const forecasts = forecastGpuPrices(markets);
	const now = new Date().toISOString().slice(0, 10);
	return loaded && forecasts.length > 0
		? {
				forecasts,
				earlier: history
					? earlierGpuPrices(markets, history, shiftDay(now, -30))
					: [],
				fetchedAt: loaded.fetchedAt,
			}
		: null;
}

async function GpuPrices(
	props: { load: ReturnType<typeof loadGpuPrices> },
	c: Context,
) {
	const loaded = await props.load;
	if (!loaded) {
		skipCache(c);
		return <p>GPU price markets are temporarily unavailable.</p>;
	}

	const { forecasts, earlier, fetchedAt } = loaded;
	const months = [
		...new Set(
			forecasts.flatMap(({ prices }) => prices.map(({ month }) => month)),
		),
	].sort();
	return (
		<>
			<div class="prices">
				{forecasts.map((forecast) => {
					const { chip, current, last } = forecast;
					const change = Math.round((last.median / current.median - 1) * 100);
					return (
						<section>
							<h2>{chip}</h2>
							<p class="muted">
								{formatGpuPrice(current.median)} in{" "}
								{formatMonth(current.month, "long")},{" "}
								{formatGpuPrice(last.median)} by{" "}
								{formatMonth(last.month, "long")} ({change > 0 ? "+" : ""}
								{change < 0 ? "−" : ""}
								{Math.abs(change)}%)
							</p>
							<PriceChart
								forecast={forecast}
								all={forecasts}
								earlier={earlier.filter((price) => price.chip === chip)}
							/>
						</section>
					);
				})}
			</div>
			<p class="muted">
				The line is the expected price and the shaded area is the likely range,
				from a 25% to a 75% chance.{" "}
				{earlier.length > 0
					? "The dashed line is what the markets expected a month ago. "
					: ""}
				Point at or tap a chart to see a month. Updated{" "}
				{formatDateTime(fetchedAt)}.
			</p>
			<section>
				<h2>Every month</h2>
				<div class="table-wrap">
					<table class="price-table">
						<thead>
							<tr>
								<th scope="col">Chip</th>
								{months.map((month) => (
									<th scope="col">{formatMonth(month)}</th>
								))}
							</tr>
						</thead>
						<tbody>
							{forecasts.map(({ chip, prices }) => (
								<tr>
									<th scope="row">{chip}</th>
									{months.map((month) => {
										const price = prices.find((price) => price.month === month);
										return (
											<td>
												{price ? (
													<>
														<a
															href={price.url}
															target="_blank"
															rel="noreferrer"
														>
															{formatGpuPrice(price.median)}
														</a>{" "}
														<small>{formatRange(price)}</small>
													</>
												) : (
													"—"
												)}
											</td>
										);
									})}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>
		</>
	);
}

/** How many days before a release or a deadline forecasts are scored. */
const leads = [
	{ days: 30, before: "A month before" },
	{ days: 14, before: "Two weeks before" },
	{ days: 7, before: "A week before" },
];

/** Loads every decided deadline and the odds before it. */
function loadDecided(
	c: Context,
): Promise<[DecidedMarket[], OddsHistory] | null> {
	return Promise.all([
		// The first odds that Rai has are from April 2026.
		fetchDecidedReleases(new Date("2026-04-01")),
		getReleaseOdds({ all: true }),
	]).catch((error) => {
		console.error(error);
		skipCache(c);
		return null;
	});
}

export const accuracy = Route.get("/releases/accuracy").use((c) => {
	return (
		<ReleasesPage
			title="Accuracy of AI model release dates"
			description="How Rai’s estimates of AI model release dates compare with what happened, and how often prediction-market odds came true."
		>
			<Accuracy load={loadDecided(c)} />
			<footer>
				<p>
					Rai began to save its forecasts on January 1, 2027. Earlier ones apply
					today’s{" "}
					<methodology.Anchor
						params={{ method: "prediction-market-release-dates" }}
					>
						method
					</methodology.Anchor>{" "}
					to Polymarket’s prices on the day, so they are what Rai would have
					shown, not what it did show.
				</p>
				<p>
					Several deadlines can depend on one release, so these are fewer
					independent results than the counts suggest. Products, GPU prices, and
					IPO dates are not scored yet, because too few of their markets have
					settled.
				</p>
			</footer>
		</ReleasesPage>
	);
});

/** The former address of the accuracy page. */
export const formerAccuracy = Route.get("/accuracy").use((c) =>
	c.redirect("/releases/accuracy", 301),
);

async function Accuracy(props: { load: ReturnType<typeof loadDecided> }) {
	const loaded = await props.load;
	if (!loaded) return <p>Past forecasts are temporarily unavailable.</p>;

	const [markets, history] = loaded;
	const today = new Date().toISOString().slice(0, 10);
	const odds = [leads[0]!, leads[2]!].map((lead) => ({
		...lead,
		score: scoreOdds(markets, history, lead.days, today),
	}));
	const scored = scoreDates(
		markets,
		history,
		leads.map(({ days }) => days),
	);
	const month = odds[0]!.score;
	const lean = oddsLean(month);
	const verdict =
		lean === "neither"
			? "That is about right."
			: lean
				? `Models have shipped ${lean} than the markets thought.`
				: "That is too few to judge them by.";
	// The charts sit side by side, so they share one height.
	const levels = Math.max(
		...leads.flatMap((_, i) =>
			placeMisses(scored, i).map(({ level }) => level + 1),
		),
	);
	return (
		<>
			<section>
				<h2>Were the odds right?</h2>
				<p>
					A deadline with 40% odds should be met 40% of the time.{" "}
					{month.count > 0
						? `A month ahead, the odds averaged ${formatProbability(month.odds)} and ${formatProbability(month.happened)} of deadlines were met. ${verdict}`
						: ""}
				</p>
				<div class="columns">
					{odds.map(({ before, score }) => (
						<div>
							<section>
								<h3>{before} the deadline</h3>
								<OddsTable score={score} />
							</section>
						</div>
					))}
				</div>
				<p class="muted">
					The bar is how often the model was out in time. The line across it is
					the average odds given, so a bar that stops short of its line means
					the odds were too high. Models that are still not out count too.
				</p>
			</section>
			<section>
				<h2>How close were the dates?</h2>
				<p>
					For models that did ship, this looks back at the date expected before
					the release. Each dot is a model, placed by how many days off the date
					was.
				</p>
				<div class="misses">
					{leads.map(({ before }, i) => {
						const { count, miss, inside, late } = summarizeDates(scored, i);
						const summary = `Typically ${miss} ${miss === 1 ? "day" : "days"} off. The release fell inside the likely window ${inside} of ${count} times.`;
						return count > 0 ? (
							<section>
								<h3>{before}</h3>
								<p class="muted">{summary}</p>
								<MissChart
									scored={scored}
									i={i}
									levels={levels}
									label={`${before} the release: ${count} models, ${late} of them expected too late. ${summary}`}
								/>
							</section>
						) : null;
					})}
				</div>
				<p class="muted">
					Left of zero is too early and right is too late. Open dots had no date
					yet, because the odds stayed under 50%, and count as off by at least
					the time to their last deadline. Point at or tap a dot for the model.
					Most misses are late because this view leaves out models that still
					have not shipped. The odds above include them.
				</p>
				<details>
					<summary>Every release</summary>
					<div class="table-wrap">
						<table>
							<thead>
								<tr>
									<th scope="col">Model</th>
									<th scope="col">Released</th>
									{leads.map(({ before }) => (
										<th scope="col">{before}</th>
									))}
								</tr>
							</thead>
							<tbody>
								{scored.map(({ name, released, forecasts }) => (
									<tr>
										<th scope="row">{name}</th>
										<td>{formatDate(released)}</td>
										{forecasts.map((forecast) => (
											<td>
												{forecast == null
													? "—"
													: forecast.expected
														? formatDate(forecast.expected)
														: `After ${formatDate(forecast.lastDeadline)}`}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</details>
			</section>
		</>
	);
}

export const methodologies = Route.get("/methodology").use(() => (
	<Page
		title="Methodology"
		description="How Rai turns prediction-market odds into company values, AI model release dates, and GPU rental prices."
	>
		<main id="content">
			<header>
				<h1>Methodology</h1>
				<p>How Rai turns market odds into values and dates.</p>
			</header>
			<div class="prose">
				<p>
					Every estimate starts with a price. A Polymarket share that pays $1 if
					something happens and trades at 40¢ puts the chance at about 40%. One
					price answers one yes-or-no question. Rai reads many of them about the
					same company, model, or chip, and finds the value or date that fits.
					The drawings below use made-up odds.
				</p>
				<h2>Values</h2>
				<p>
					Some markets ask whether a company’s valuation will rise or fall to
					set levels by a deadline. Rai finds the value today that best explains
					all of those odds at once.
				</p>
				<TargetsFigure />
				<p>
					Others ask what a company will be worth on its first day of trading.
					Rai weighs each answer by its odds and discounts the result to today,
					at 10% a year.
				</p>
				<FirstDayFigure />
				<p>For a company with both kinds of market, Rai shows the average.</p>
				<h2>Dates</h2>
				<p>
					Release markets ask whether a model will be out by each of several
					deadlines. The date Rai shows is when those odds reach 50%, assuming
					they rise steadily from one deadline to the next. If they never reach
					50%, Rai says so instead of guessing. IPO dates work the same way.
				</p>
				<ReleaseFigure />
				<h2>Prices</h2>
				<p>
					Markets on GPU rental prices ask whether a month’s average will be
					above each of several levels. The price Rai shows is where those odds
					cross 50%, so the average is as likely to land above it as below. Each
					month is worked out on its own.
				</p>
				<h2>Precision</h2>
				<p>
					An exact figure or day is the middle of a range, not a promise. Many
					of these markets are small, so one trade can move an estimate. Open a
					company or a model, or follow the link on a GPU price, to see the odds
					behind it. The <accuracy.Anchor>accuracy page</accuracy.Anchor>{" "}
					compares past forecasts with what happened.
				</p>
				<h2>In detail</h2>
			</div>
			<ul class="list methods">
				{methods.map(({ name, content }) => (
					<li>
						<methodology.Anchor params={{ method: name }}>
							<span>{content.frontmatter.title}</span>{" "}
							<small>{content.frontmatter.summary}</small>
						</methodology.Anchor>
					</li>
				))}
			</ul>
		</main>
	</Page>
));

export const roadmap = Route.get("/roadmap").use(() => (
	<Page
		title="Roadmap"
		description="Rai’s public roadmap for prediction-market estimates: accuracy, coverage, and the long-term Rai Stone instrument concept."
	>
		<main id="content">
			<header>
				<h1>Roadmap</h1>
				<p>
					Work Rai may pursue, then what has shipped. It is a research queue,
					not a release schedule.
				</p>
			</header>
			{roadmapStages.map((stage) => (
				<section class="list roadmap" id={stage.id}>
					<h2>{stage.title}</h2>
					<div>
						{roadmapItems
							.filter((item) => item.stage === stage.id)
							.map((item) => (
								<details id={item.id}>
									<summary>
										<span>{item.title}</span>
										<span>{roadmapStatus[item.status]}</span>
									</summary>
									<div class="prose">
										<p>{item.summary}</p>
										<ul>
											{item.points.map((point) => (
												<li>{point}</li>
											))}
										</ul>
										{item.id === "rai-stone" ? <StoneModel /> : null}
									</div>
								</details>
							))}
					</div>
				</section>
			))}
			<section class="list roadmap" id="shipped">
				<h2>Shipped</h2>
				<div>
					{shipped.map(({ date, title, summary }) => (
						<details>
							<summary>
								<span>{title}</span>
								<span>{formatDate(date)}</span>
							</summary>
							<div class="prose">
								<p>{summary}</p>
							</div>
						</details>
					))}
				</div>
			</section>
			<footer>
				<p>Reviewed December 30, 2026.</p>
			</footer>
		</main>
	</Page>
));

function StoneModel() {
	return (
		<>
			<p>The proposed path from markets to a unit:</p>
			<ol>
				<li>Eligible contracts define priced company outcomes.</li>
				<li>Rules determine collateral and contract exposure.</li>
				<li>Market marks and Rai’s math produce an auditable value.</li>
				<li>A future legal instrument could track that value.</li>
			</ol>
			<p>
				No Rai Stone exists today. This is long-term feasibility research. It is
				not a product announcement, offering, or launch schedule. Public access
				cannot be assumed and would depend on the instrument’s legal
				classification, licensed distribution, and investor eligibility.
			</p>
		</>
	);
}

export const health = Route.get("/health").use((c) => {
	c.res.headers.set("Cache-Control", "private, no-store");
	return c.json({
		status: "ok",
		framework: "ovr",
		methods: methods.length,
	});
});

/**
 * Lists anything that needs a person, such as a company that lost its market.
 * `.github/workflows/market-status.yml` turns problems into a GitHub issue.
 */
export const status = Route.get("/api/status").use(async (c) => {
	expose(c.res.headers);
	c.res.headers.set("Cache-Control", "private, no-store");
	const gpuCheck = fetchGpuMarkets().then(
		({ markets, problems }) =>
			forecastGpuPrices(markets).length > 0
				? problems
				: [...problems, "Rai found no GPU rental price markets."],
		() => ["Rai could not load the GPU rental price markets."],
	);
	const ipoCheck = fetchIpoDates().then(
		({ contracts, problems }) =>
			contracts.length > 0
				? problems
				: [...problems, "Rai found no IPO date markets."],
		() => ["Rai could not load the IPO date markets."],
	);
	const productCheck = fetchProductMarkets().then(
		({ markets }) =>
			markets.length > 0 ? [] : ["Rai found no product release markets."],
		() => ["Rai could not load the product release markets."],
	);
	const [catalog, recorded, latest] = await Promise.all([
		getCatalog(),
		getRecordedCompanies(),
		getLatestRun(),
	]).catch(() => []);
	const marketProblems = (
		await Promise.all([gpuCheck, ipoCheck, productCheck])
	).flat();
	if (!catalog || !recorded) {
		return c.json(
			{ ok: false, problems: ["Rai could not load its companies."] },
			503,
		);
	}

	const problems = [...catalog.problems, ...marketProblems];
	if (!latest || Date.now() - new Date(latest).getTime() > 26 * 3_600_000) {
		problems.push(
			`No daily snapshot has been recorded since ${latest ? formatDateTime(latest) : "tracking began"}.`,
		);
	}
	if (latest) problems.push(...(await missingForecasts(new Date(latest))));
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

export const methodology = Route.get("/methodology/:method").use(async (c) => {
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
				<main id="content">
					<h1>No Markdown file matches this method.</h1>
					<methodology.Anchor params={{ method: "prediction-market-ipo" }}>
						View the IPO method
					</methodology.Anchor>
				</main>
			</Page>
		);
	}

	const { frontmatter, html } = method.content;

	return (
		<Page
			title={frontmatter.title}
			description={frontmatter.description}
			fonts={[mathRegular, mathItalic]}
			entries={[mathEntry]}
		>
			<main id="content">
				<header>
					<h1>{frontmatter.title}</h1>
					<p>
						{frontmatter.status} · {frontmatter.updated} ·{" "}
						{frontmatter.readTime}
					</p>
				</header>
				<article class="prose">
					{Render.raw({ markup: html })}
					<MethodSources method={method.name} />
				</article>
			</main>
		</Page>
	);
});
