import {
	gpuPrice,
	gpuTitle,
	type GpuContract,
	type GpuMarket,
} from "@/server/gpu-prices";
import {
	formatDate,
	formatMoney,
	type Outcome,
	type ThresholdObservation,
} from "@/server/model";
import { matchRelease, type DecidedMarket } from "@/server/accuracy";
import { ipoQuestion, ipoSlug, type IpoContract } from "@/server/ipos";
import { makers, productHistory, productName } from "@/server/products";
import { releaseHistory } from "@/server/release-history";
import {
	distinctWords,
	labs,
	mergeReleases,
	releaseDeadline,
	releaseName,
	releaseNotes,
	sameRelease,
	type PastRelease,
	type ReleaseContract,
	type ReleaseMarket,
} from "@/server/releases";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value != null && !Array.isArray(value);
}

function text(value: unknown, name: string) {
	if (typeof value !== "string" || !value.trim()) {
		throw new Error(`Polymarket response is missing ${name}.`);
	}
	return value;
}

function optionalText(value: unknown) {
	return typeof value === "string" && value.trim() ? value : null;
}

function number(value: unknown) {
	const parsed =
		typeof value === "number"
			? value
			: typeof value === "string"
				? Number(value)
				: Number.NaN;
	return Number.isFinite(parsed) ? parsed : null;
}

function strings(value: unknown) {
	if (typeof value !== "string") return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(value);
	} catch {
		return [];
	}
	return Array.isArray(parsed)
		? parsed.filter((item): item is string => typeof item === "string")
		: [];
}

/** Reads the first full date in a market's rules, such as "June 30, 2027". */
function rulesDate(rules: string) {
	const match = /\b([A-Z][a-z]+ \d{1,2}, \d{4})\b/.exec(rules)?.[1];
	const date = match ? new Date(`${match} 12:00 UTC`) : null;
	return date && !Number.isNaN(date.valueOf())
		? date.toISOString().slice(0, 10)
		: null;
}

const cache = new Map<string, { expires: number; request: Promise<unknown> }>();

async function json(url: string, ttl = 60_000) {
	const found = cache.get(url);
	if (found && found.expires > Date.now()) return found.request;

	const load = async () => {
		const response = await fetch(url, {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(8_000),
		});
		if (!response.ok) {
			throw new Error(`Polymarket returned HTTP ${response.status}.`);
		}
		return response.json() as Promise<unknown>;
	};
	// Tried twice: a page rendered without its market data is cached for a day.
	const request = load().catch(load);
	cache.set(url, { expires: Date.now() + ttl, request });

	try {
		return await request;
	} catch (error) {
		cache.delete(url);
		throw error;
	}
}

/** Lists every event with a tag. Pages are cached, so repeats are free. */
async function fetchTagged(tag: string, options: { closedSince?: Date } = {}) {
	const events: Record<string, unknown>[] = [];
	const limit = 100;
	for (let offset = 0; ; offset += limit) {
		const url = new URL("https://gamma-api.polymarket.com/events");
		url.searchParams.set("tag_slug", tag);
		url.searchParams.set("closed", String(options.closedSince != null));
		if (options.closedSince) {
			url.searchParams.set(
				"end_date_min",
				`${options.closedSince.toISOString().slice(0, 10)}T00:00:00Z`,
			);
		}
		url.searchParams.set("limit", String(limit));
		url.searchParams.set("offset", String(offset));
		const page = await json(url.toString());
		if (!Array.isArray(page)) {
			throw new Error(`Polymarket returned invalid ${tag} events.`);
		}
		events.push(...page.filter(isRecord));
		if (page.length < limit) return events;
	}
}

async function fetchParticipants(conditionId: string) {
	const wallets = new Set<string>();
	for (const offset of [0, 10_000]) {
		const url = new URL("https://data-api.polymarket.com/trades");
		url.searchParams.set("market", conditionId);
		url.searchParams.set("limit", "10000");
		url.searchParams.set("offset", String(offset));
		url.searchParams.set("takerOnly", "false");
		const value = await json(url.toString(), 5 * 60_000);
		if (!Array.isArray(value)) {
			throw new Error("Polymarket returned invalid participant data.");
		}
		for (const trade of value) {
			if (isRecord(trade) && typeof trade.proxyWallet === "string") {
				wallets.add(trade.proxyWallet);
			}
		}
		if (value.length < 10_000) return wallets.size;
	}
	return null;
}

function quote(market: Record<string, unknown>, label: string) {
	const bid = number(market.bestBid);
	const ask = number(market.bestAsk);
	const lastTrade = number(market.lastTradePrice);
	if (bid != null && ask != null && bid > ask) {
		throw new Error(`Crossed Polymarket quote for ${label}.`);
	}

	const outcomes = strings(market.outcomes);
	const prices = strings(market.outcomePrices).map(number);
	const yes = outcomes.findIndex(
		(outcome) => outcome.toLocaleLowerCase("en-US") === "yes",
	);
	const fallback = yes >= 0 ? (prices[yes] ?? null) : null;
	// The midpoint of a wide or one-sided quote is mostly noise. The last trade
	// is used instead, moved inside the current quote if the market has left it.
	const midpoint = bid != null && ask != null ? (bid + ask) / 2 : null;
	const wide = bid == null || ask == null || ask - bid > 0.1 + 1e-9;
	const traded = wide && lastTrade != null;
	const rawProbability = traded
		? Math.min(ask ?? 1, Math.max(bid ?? 0, lastTrade))
		: (midpoint ?? fallback);
	if (rawProbability == null || rawProbability < 0 || rawProbability > 1) {
		throw new Error(`No valid probability for ${label}.`);
	}

	return {
		bid,
		ask,
		lastTrade,
		rawProbability,
		selectedMethod: traded
			? "Last trade"
			: midpoint != null
				? "Displayed bid–ask midpoint"
				: "Gamma Yes price",
	};
}

const tags = { targets: "privates", ipos: "ipos" };

/** A market is ignored in its last days, when its price only reflects expiry. */
const minimumDays = 7;

/** An IPO ladder that has barely traded holds placeholder quotes. */
const minimumLadderVolume = 50_000;

export type MarketEvent = {
	slug: string;
	title: string;
	url: string;
	/** Last calendar day the market covers. */
	deadline: string;
};

export type DiscoveredCompany = {
	slug: string;
	name: string;
	/** Rise and fall markets, one per deadline. */
	targets: MarketEvent[];
	/** The most traded usable IPO ladder. */
	ladder?: MarketEvent;
};

export function companySlug(name: string) {
	return name
		.replace(/\(.*?\)/g, "")
		.trim()
		.toLocaleLowerCase("en-US")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

function dollars(value: string, unit: string) {
	return Number(value) * (unit === "T" ? 1_000_000 : 1_000);
}

/** Reads "↑$1.25T" as an upward target of 1,250,000 (millions of USD). */
function parseTarget(title: unknown) {
	const match =
		typeof title === "string"
			? /^([↑↓])\s*\$([\d.]+)([BT])$/.exec(title.trim())
			: null;
	if (!match?.[2] || !match[3]) return null;
	return {
		direction: match[1] === "↑" ? ("up" as const) : ("down" as const),
		value: dollars(match[2], match[3]),
	};
}

/** Reads "<$20B", "750B–1T", "$500B+", or "No IPO by ..." as one outcome. */
function parseBracket(title: unknown) {
	if (typeof title !== "string") return null;
	if (/^No IPO\b/i.test(title)) {
		return { kind: "no_ipo" as const, lower: null, upper: null };
	}
	const match =
		/^(<)?([\d.]+)([BT])?(?:[–-]([\d.]+)([BT])|(\+))?$/.exec(
			title.replace(/[$\s]/g, ""),
		) ?? [];
	const [, below, first, firstUnit, second, secondUnit, above] = match;
	const unit = firstUnit ?? secondUnit;
	if (!first || !unit) return null;
	const value = dollars(first, unit);
	if (below && !second && !above) {
		return { kind: "range" as const, lower: null, upper: value };
	}
	if (above && !below) {
		return { kind: "range" as const, lower: value, upper: null };
	}
	return second && secondUnit && !below
		? {
				kind: "range" as const,
				lower: value,
				upper: dollars(second, secondUnit),
			}
		: null;
}

/** Orders a ladder by value, or returns nothing unless it covers every value. */
function parseLadder(markets: Record<string, unknown>[]) {
	const parsed = markets.map((market) => {
		const bracket =
			market.closed === true ? null : parseBracket(market.groupItemTitle);
		return bracket ? { ...bracket, market } : null;
	});
	const outcomes = parsed.filter((value) => value != null);
	const ranges = outcomes
		.filter(({ kind }) => kind === "range")
		.sort((a, b) => (a.lower ?? 0) - (b.lower ?? 0));
	const complete =
		outcomes.length === markets.length &&
		outcomes.length === ranges.length + 1 &&
		ranges.length > 1 &&
		ranges[0]?.lower === null &&
		ranges.at(-1)?.upper === null &&
		ranges.every(
			({ lower }, i) => i === 0 || (lower && lower === ranges[i - 1]?.upper),
		);
	return complete
		? [...ranges, ...outcomes.filter(({ kind }) => kind === "no_ipo")]
		: null;
}

function parseEvent(event: Record<string, unknown>) {
	const title = optionalText(event.title);
	const slug = optionalText(event.slug);
	const rules = optionalText(event.description);
	const deadline = rules ? rulesDate(rules) : null;
	const markets = Array.isArray(event.markets)
		? event.markets.filter(isRecord)
		: [];
	return title && slug && rules && deadline
		? {
				source: {
					slug,
					title,
					url: `https://polymarket.com/event/${slug}`,
					deadline,
				} satisfies MarketEvent,
				rules,
				markets,
				updatedAt: optionalText(event.updatedAt),
				volume: number(event.volume) ?? 0,
			}
		: null;
}

function resolvedYes(market: Record<string, unknown>) {
	const yes = strings(market.outcomes).findIndex(
		(outcome) => outcome.toLocaleLowerCase("en-US") === "yes",
	);
	return (
		market.closed === true &&
		Number(strings(market.outcomePrices)[yes] ?? 0) > 0.99
	);
}

/** Finds every company with an open valuation market, and those now public. */
export async function discoverCompanies(now = new Date()) {
	const [targets, ipos] = await Promise.all([
		fetchTagged(tags.targets),
		fetchTagged(tags.ipos),
	]);
	const found = new Map<string, DiscoveredCompany & { ladderVolume: number }>();
	const listed = new Set<string>();
	// Events that look like valuation markets but no longer match the format.
	const unrecognized: string[] = [];
	const cutoff = now.getTime() + minimumDays * 86_400_000;
	const current = (deadline: string) =>
		new Date(`${deadline}T12:00:00Z`).getTime() > cutoff;
	const entry = (name: string) => {
		const slug = companySlug(name);
		const company = found.get(slug) ?? {
			slug,
			name,
			targets: [],
			ladderVolume: 0,
		};
		found.set(slug, company);
		return company;
	};

	for (const value of targets) {
		const title = optionalText(value.title) ?? "";
		if (!/\bvaluation hit\b/i.test(title)) continue;
		const name = /^Will (.+?)['’]s? valuation hit\b/i.exec(title)?.[1];
		const event = parseEvent(value);
		if (
			!name ||
			!event?.rules.includes("Nasdaq Private Market") ||
			!event.markets.some(({ groupItemTitle }) => parseTarget(groupItemTitle))
		) {
			unrecognized.push(title);
			continue;
		}
		if (current(event.source.deadline)) entry(name).targets.push(event.source);
	}

	for (const value of ipos) {
		const title = optionalText(value.title) ?? "";
		// "Which companies IPO before 2028?" has one market for each company.
		if (/\bIPOs? before \d{4}\?$/.test(title) && Array.isArray(value.markets)) {
			for (const market of value.markets.filter(isRecord)) {
				const name = optionalText(market.groupItemTitle);
				if (name && resolvedYes(market)) listed.add(companySlug(name));
			}
			continue;
		}
		const name = /^(.+?) IPO Closing Market Cap$/i.exec(title)?.[1];
		if (!name) continue;
		const event = parseEvent(value);
		if (!event || !parseLadder(event.markets)) {
			unrecognized.push(title);
			continue;
		}
		if (!current(event.source.deadline) || event.volume < minimumLadderVolume) {
			continue;
		}
		const company = entry(name);
		if (event.volume > company.ladderVolume) {
			company.ladder = event.source;
			company.ladderVolume = event.volume;
		}
	}

	return {
		companies: [...found.values()].map(
			({ ladderVolume: _, ...company }): DiscoveredCompany => ({
				...company,
				targets: company.targets.toSorted((a, b) =>
					a.deadline.localeCompare(b.deadline),
				),
			}),
		),
		listed,
		unrecognized,
	};
}

async function findEvent(tag: string, slug: string) {
	const value = (await fetchTagged(tag)).find((event) => event.slug === slug);
	const event = value ? parseEvent(value) : null;
	if (!event) throw new Error(`Polymarket event ${slug} is no longer open.`);
	return event;
}

/** Fetches every outcome of an IPO ladder. */
export async function fetchLadder(source: MarketEvent) {
	const event = await findEvent(tags.ipos, source.slug);
	const ladder = parseLadder(event.markets);
	if (!ladder) throw new Error(`${source.title} is not a complete ladder.`);
	const fetchedAt = new Date().toISOString();

	return ladder.map(({ kind, lower, upper, market }, i): Outcome => {
		const label =
			kind === "no_ipo"
				? `No IPO by ${formatDate(source.deadline)}`
				: lower == null
					? `Under ${formatMoney(upper ?? 0)}`
					: upper == null
						? `Over ${formatMoney(lower)}`
						: `${formatMoney(lower)}–${formatMoney(upper)}`;
		const slug = text(market.slug, "market slug");
		return {
			key: slug,
			label,
			kind,
			lower,
			upper,
			// Open brackets have no midpoint, so a fixed distance is assumed.
			representativeValue:
				kind === "no_ipo"
					? null
					: lower == null
						? (upper ?? 0) * 0.75
						: upper == null
							? lower * 1.2
							: (lower + upper) / 2,
			...quote(market, label),
			sourceEvent: source.title,
			sourceMarket: slug,
			sourceQuestion: text(market.question, "market question"),
			volume: number(market.volume),
			liquidity: number(market.liquidity),
			sourceUrl: `${source.url}/${slug}`,
			sourceUpdatedAt: optionalText(market.updatedAt) ?? event.updatedAt,
			fetchedAt,
			sortOrder: i + 1,
		};
	});
}

/** Fetches every rise and fall target that is still open in the given events. */
export async function fetchTargets(
	sources: MarketEvent[],
	participants = true,
) {
	const fetchedAt = new Date().toISOString();
	const targets = await Promise.all(
		sources.map(async (source) => {
			const event = await findEvent(tags.targets, source.slug);
			return Promise.all(
				event.markets.map(
					async (market): Promise<ThresholdObservation | null> => {
						// A closed target was already reached, so it has no live price.
						const target =
							market.closed === true
								? null
								: parseTarget(market.groupItemTitle);
						if (!target) return null;
						const label = `${target.direction === "up" ? "Rises to" : "Falls to"} ${formatMoney(target.value)}`;
						let selected: ReturnType<typeof quote>;
						try {
							selected = quote(market, label);
						} catch {
							// One target without a usable quote does not hide the others.
							return null;
						}
						const slug = text(market.slug, "market slug");
						return {
							key: slug,
							label,
							...target,
							deadline: source.deadline,
							provider: "polymarket",
							...selected,
							sourceEvent: source.title,
							sourceMarket: slug,
							sourceQuestion: text(market.question, "market question"),
							volume: number(market.volume),
							liquidity: number(market.liquidity),
							participants: participants
								? await fetchParticipants(
										text(market.conditionId, "condition ID"),
									).catch(() => null)
								: null,
							sourceUrl: `${source.url}/${slug}`,
							sourceUpdatedAt:
								optionalText(market.updatedAt) ?? event.updatedAt,
							fetchedAt,
						};
					},
				),
			);
		}),
	);
	return targets.flat().filter((target) => target != null);
}

function eventLab(event: Record<string, unknown>) {
	const tags = Array.isArray(event.tags)
		? event.tags.map((tag) => (isRecord(tag) ? tag.slug : null))
		: [];
	return labs.find((lab) => lab.tags.some((tag) => tags.includes(tag)));
}

function parseRelease(event: unknown): ReleaseMarket | null {
	if (!isRecord(event) || !Array.isArray(event.markets)) return null;
	const title = optionalText(event.title);
	const slug = optionalText(event.slug);
	const lab = eventLab(event);
	// Leaves out other products, benchmark scores, and model-name markets.
	if (
		!title ||
		!slug ||
		!lab ||
		!/\bqualifying model must\b/i.test(optionalText(event.description) ?? "")
	) {
		return null;
	}

	const priced = releaseContracts(event.markets, title);
	// "Released on" events repeat the claim of a "released by" event.
	if (priced.undated) return null;
	return {
		name: releaseName(title),
		lab: lab.slug,
		url: `https://polymarket.com/event/${slug}`,
		contracts: priced.contracts,
		waiting: priced.waiting,
	};
}

/** Reads the odds for each open deadline of a release event. */
function releaseContracts(markets: unknown[], title: string) {
	const contracts: ReleaseContract[] = [];
	let undated = false;
	let waiting = false;
	for (const market of markets) {
		if (!isRecord(market) || market.closed === true) continue;
		const deadline = releaseDeadline(optionalText(market.question) ?? "");
		if (!deadline) {
			undated = true;
			continue;
		}
		try {
			const { bid, ask, lastTrade, rawProbability } = quote(market, title);
			// A new market opens at 2¢ to 98¢. Until someone trades or narrows it,
			// its midpoint is not a forecast.
			if (lastTrade == null && (ask ?? 1) - (bid ?? 0) > 0.25) {
				waiting = true;
				continue;
			}
			contracts.push({
				deadline,
				rawProbability,
				bid,
				ask,
				volume: number(market.volume),
			});
		} catch {
			// One contract without a usable quote does not hide the others.
		}
	}
	return { contracts, undated, waiting };
}

/** Reads an open event on when a maker's product will be out. */
export function parseProduct(
	event: Record<string, unknown>,
	maker: (typeof makers)[number],
): ReleaseMarket | null {
	const title = optionalText(event.title);
	const slug = optionalText(event.slug);
	const name = title ? productName(title, maker.name) : null;
	if (!title || !slug || !name || !Array.isArray(event.markets)) return null;
	const tags = Array.isArray(event.tags) ? event.tags : [];
	if (tags.some((tag) => isRecord(tag) && tag.slug === "ai-releases")) {
		return null;
	}
	const { contracts, waiting } = releaseContracts(event.markets, title);
	return {
		name,
		lab: maker.slug,
		url: `https://polymarket.com/event/${slug}`,
		contracts,
		waiting,
	};
}

/** Discovers every open event on when a product will be out. */
export async function fetchProductMarkets() {
	const markets = await Promise.all(
		makers.map(async (maker) =>
			(await fetchTagged(maker.tag)).map((event) => parseProduct(event, maker)),
		),
	);
	return {
		fetchedAt: new Date().toISOString(),
		markets: markets.flat().filter((market) => market != null),
	};
}

/** Finds the products that were released since a date, latest first. */
export async function fetchPastProducts(since: Date, now = new Date()) {
	// Older ones are in the code, and these tags have many other closed events.
	const closedSince = new Date(now.getTime() - 120 * 86_400_000);
	const found = await Promise.all(
		makers
			// OpenAI's tag is almost all models.
			.filter(({ slug }) => slug !== "openai")
			.map(async (maker) =>
				(await fetchTagged(maker.tag, { closedSince })).flatMap((event) => {
					const title = optionalText(event.title) ?? "";
					const name = productName(title, maker.name);
					const date = name ? settledDate(event) : null;
					return name && date ? { name, lab: maker.slug, date } : [];
				}),
			),
	);
	const from = since.toISOString().slice(0, 10);
	return mergeReleases(found.flat(), productHistory).filter(
		({ date }) => date >= from,
	);
}

/** Discovers every open "model released by" event for the supported labs. */
export async function fetchReleaseMarkets() {
	const events = await fetchTagged("ai-releases");
	return {
		fetchedAt: new Date().toISOString(),
		markets: events
			.map(parseRelease)
			.filter((market): market is ReleaseMarket => market != null),
	};
}

/**
 * Reads the odds that companies go public by a date, from events on one company
 * and from the list of many. Returns null for other events, and throws when a
 * known kind has changed.
 */
export function parseIpoDates(
	event: Record<string, unknown>,
	now = new Date(),
): IpoContract[] | null {
	const title = optionalText(event.title) ?? "";
	const list = /^(?:which companies )?IPOs? before \d{4}\?$/i.test(title);
	if (!list && !/^(?!.* files IPO )[^:]+ IPO by\b/i.test(title)) return null;
	if (
		!/\b(?:(?:completes|prices) an initial public offering \(IPO\)|shares are listed on a public securities exchange)/i.test(
			optionalText(event.description) ?? "",
		)
	) {
		throw new Error(`The rules of “${title}” have changed.`);
	}

	const url = `https://polymarket.com/event/${text(event.slug, "event slug")}`;
	const contracts: IpoContract[] = [];
	for (const market of Array.isArray(event.markets) ? event.markets : []) {
		if (!isRecord(market) || market.closed === true) continue;
		const parsed = ipoQuestion(optionalText(market.question) ?? "");
		if (!parsed) continue;
		const left = new Date(`${parsed.deadline}T12:00:00Z`).getTime() - +now;
		if (left < minimumDays * 86_400_000) continue;
		try {
			const { bid, ask, rawProbability } = quote(market, title);
			// Some of these are new and barely traded, so their quotes say little.
			if ((ask ?? 1) - (bid ?? 0) > 0.25) continue;
			contracts.push({
				slug: ipoSlug(companySlug(parsed.name)),
				name: parsed.name.replace(/\s*\(.*?\)/g, ""),
				url,
				deadline: parsed.deadline,
				rawProbability,
				bid,
				ask,
				volume: number(market.volume),
			});
		} catch {
			// One contract without a usable quote does not hide the others.
		}
	}
	return contracts;
}

/** Finds the odds that private companies go public by a date. */
export async function fetchIpoDates() {
	const contracts: IpoContract[] = [];
	const problems: string[] = [];
	for (const event of await fetchTagged(tags.ipos)) {
		try {
			contracts.push(...(parseIpoDates(event) ?? []));
		} catch (error) {
			problems.push(error instanceof Error ? error.message : String(error));
		}
	}
	return { fetchedAt: new Date().toISOString(), contracts, problems };
}

/** The final "Yes" price of a settled contract: 1 or 0. */
function settledPrice(market: Record<string, unknown>) {
	const yes = strings(market.outcomes).indexOf("Yes");
	const price = number(strings(market.outcomePrices)[yes]);
	if (price !== 0 && price !== 1) {
		throw new Error("The contract closed without a clear result.");
	}
	return price;
}

/** Returns null for other events, and throws when a known kind has changed. */
export function parseGpuMarket(
	event: Record<string, unknown>,
): GpuMarket | null {
	const title = optionalText(event.title) ?? "";
	const parsed = gpuTitle(title);
	if (!parsed) return null;
	const { chip, label, month } = parsed;
	if (
		!optionalText(event.description)?.includes(
			`average Ornn ${chip} index value in ${label} is above the specified price`,
		)
	) {
		throw new Error(`The rules of “${title}” have changed.`);
	}

	const contracts: GpuContract[] = [];
	for (const market of Array.isArray(event.markets) ? event.markets : []) {
		if (!isRecord(market)) continue;
		const price = gpuPrice(optionalText(market.question) ?? "");
		if (price == null) continue;
		try {
			const { bid, ask, rawProbability } =
				market.closed === true
					? { bid: null, ask: null, rawProbability: settledPrice(market) }
					: quote(market, title);
			contracts.push({
				price,
				rawProbability,
				bid,
				ask,
				volume: number(market.volume),
			});
		} catch {
			// One contract without a usable quote does not hide the others.
		}
	}
	if (contracts.length < 3) {
		throw new Error(`“${title}” has too few usable prices.`);
	}
	return {
		chip,
		month,
		url: `https://polymarket.com/event/${text(event.slug, "event slug")}`,
		contracts,
	};
}

/** Discovers every GPU rental price event, open or settled in the past year. */
export async function fetchGpuMarkets() {
	const closedSince = new Date(Date.now() - 365 * 86_400_000);
	const events = await Promise.all([
		fetchTagged("ornn"),
		fetchTagged("ornn", { closedSince }),
	]);
	const markets: GpuMarket[] = [];
	const problems: string[] = [];
	for (const event of events.flat()) {
		try {
			const market = parseGpuMarket(event);
			if (market) markets.push(market);
		} catch (error) {
			problems.push(error instanceof Error ? error.message : String(error));
		}
	}
	return { fetchedAt: new Date().toISOString(), markets, problems };
}

const easternDate = new Intl.DateTimeFormat("en-CA", {
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	timeZone: "America/New_York",
});

/** When a market closed. Polymarket writes "2026-12-11 21:06:38.14407+00". */
function closedAt(market: Record<string, unknown>) {
	const time = new Date(
		(optionalText(market.closedTime) ?? "").replace(" ", "T").slice(0, 19) +
			"Z",
	).getTime();
	return Number.isFinite(time) ? time : null;
}

/**
 * Reads the release that settled a closed "released on" or "released by" event.
 * The first gives the day. The second only closes once the release is confirmed,
 * which is usually the same day.
 */
export function parsePastRelease(event: Record<string, unknown>) {
	const title = optionalText(event.title);
	const lab = eventLab(event);
	const kind = /\breleased (by|on)\b/i.exec(title ?? "")?.[1];
	if (!title || !lab || !kind || !Array.isArray(event.markets)) return null;

	const settled = settledYes(event.markets);
	const name = releaseName(title);
	if (kind.toLowerCase() === "on") {
		for (const market of settled) {
			const day = /\breleased on ([A-Z][a-z]+ \d{1,2}, \d{4})\?$/.exec(
				optionalText(market.question) ?? "",
			)?.[1];
			if (day) {
				const date = new Date(`${day} UTC`).toISOString().slice(0, 10);
				return { exact: true, name, lab: lab.slug, date };
			}
		}
		return null;
	}

	const date = settledDate(event);
	return date ? { exact: false, name, lab: lab.slug, date } : null;
}

/** The markets that closed because the release happened. */
function settledYes(markets: unknown[]) {
	return markets
		.filter(isRecord)
		.filter(
			(market) =>
				market.closed === true &&
				strings(market.outcomes)[0] === "Yes" &&
				Number(strings(market.outcomePrices)[0]) > 0.99,
		);
}

/** The day an event's first market closed because the release happened. */
function settledDate(event: Record<string, unknown>) {
	const closed = settledYes(Array.isArray(event.markets) ? event.markets : [])
		.map(closedAt)
		.filter((time) => time != null);
	return closed.length > 0 ? easternDate.format(Math.min(...closed)) : null;
}

/** Finds the models that labs released since a date, latest first. */
export async function fetchPastReleases(since: Date) {
	// An event keeps its first end date when later deadlines are added.
	const closedSince = new Date(since.getTime() - 90 * 86_400_000);
	const [closed, open] = await Promise.all([
		fetchTagged("ai-releases", { closedSince }),
		fetchTagged("ai-releases"),
	]);
	// Rules give the model's real name and date, so they come first.
	const notes = [...closed, ...open].flatMap((event) => {
		const lab = eventLab(event);
		const rules = new Set([
			optionalText(event.description) ?? "",
			...(Array.isArray(event.markets) ? event.markets : []).map((market) =>
				isRecord(market) ? (optionalText(market.description) ?? "") : "",
			),
		]);
		return lab
			? [...rules]
					.flatMap(releaseNotes)
					.map((note): PastRelease => ({ ...note, lab: lab.slug }))
			: [];
	});
	const settled = closed
		.map(parsePastRelease)
		.filter((release) => release != null)
		.sort(
			(a, b) =>
				Number(b.exact) - Number(a.exact) ||
				distinctWords(b.name).size - distinctWords(a.name).size,
		);
	const from = since.toISOString().slice(0, 10);
	return mergeReleases(
		[
			...new Map(
				notes.map((note) => [`${note.lab} ${note.name} ${note.date}`, note]),
			).values(),
			...settled.map(({ name, lab, date }) => ({ name, lab, date })),
		],
		releaseHistory,
	).filter(({ date }) => date >= from);
}

/** Reads which deadlines of a "released by" event have been decided. */
export function parseDecided(
	event: Record<string, unknown>,
): DecidedMarket | null {
	const title = optionalText(event.title);
	const slug = optionalText(event.slug);
	if (!title || !slug || !/\breleased by\b/i.test(title)) return null;

	const outcomes: DecidedMarket["outcomes"] = [];
	const releases: number[] = [];
	for (const market of Array.isArray(event.markets) ? event.markets : []) {
		if (!isRecord(market) || market.closed !== true) continue;
		const deadline = releaseDeadline(optionalText(market.question) ?? "");
		if (!deadline) continue;
		let happened: boolean;
		try {
			happened = settledPrice(market) === 1;
		} catch {
			continue;
		}
		outcomes.push({ deadline, happened });
		const closed = closedAt(market);
		if (happened && closed != null) releases.push(closed);
	}
	if (outcomes.length === 0) return null;

	const lab = eventLab(event)?.slug ?? null;
	const name = releaseName(title);
	if (releases.length === 0) {
		return { slug, name, lab, released: null, outcomes };
	}
	const date = easternDate.format(Math.min(...releases));
	const known = lab
		? matchRelease({ name, lab, date }, releaseHistory, sameRelease)
		: undefined;
	return {
		slug,
		name: known?.name ?? name,
		lab,
		released: known?.date ?? date,
		outcomes,
	};
}

/**
 * Finds every release market with a decided deadline. Models that are still not
 * out are included, or only the forecasts that came true would be scored.
 */
export async function fetchDecidedReleases(since: Date) {
	const events = await Promise.all([
		fetchTagged("ai-releases", { closedSince: since }),
		fetchTagged("ai-releases"),
	]);
	return events
		.flat()
		.map(parseDecided)
		.filter((market) => market != null);
}
