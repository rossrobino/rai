import type {
	PredictionIpoMethod,
	PredictionThresholdMethod,
} from "@/server/company-schema";
import {
	formatMoney,
	type Outcome,
	type ThresholdObservation,
} from "@/server/model";
import {
	labs,
	releaseDeadline,
	releaseName,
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

function includesDate(value: string, date: string) {
	const parsed = new Date(`${date}T12:00:00Z`);
	if (!Number.isFinite(parsed.getTime())) return false;
	const long = new Intl.DateTimeFormat("en-US", {
		month: "long",
		day: "numeric",
		year: "numeric",
		timeZone: "UTC",
	}).format(parsed);
	const short = new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
		timeZone: "UTC",
	}).format(parsed);
	return value.includes(date) || value.includes(long) || value.includes(short);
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

function parseEvent(value: unknown, expectedSlug: string) {
	if (!isRecord(value)) {
		throw new Error("Polymarket returned an invalid event.");
	}
	const slug = text(value.slug, "event slug");
	if (slug !== expectedSlug) {
		throw new Error(`Polymarket returned an unexpected event: ${slug}.`);
	}
	if (!Array.isArray(value.markets)) {
		throw new Error(`Polymarket event ${slug} has no markets.`);
	}
	return {
		slug,
		title: text(value.title, "event title"),
		description: text(value.description, "event rules"),
		resolutionSource: optionalText(value.resolutionSource),
		updatedAt: optionalText(value.updatedAt),
		markets: value.markets,
	};
}

async function fetchEvents(
	events: Array<{ id: string; slug: string; url: string; api: string }>,
) {
	const values = await Promise.all(
		events.map(async (event) => ({
			...parseEvent(await json(event.api), event.slug),
			id: event.id,
			url: event.url,
		})),
	);
	return { fetchedAt: new Date().toISOString(), values };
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
		sourceUpdatedAt: optionalText(market.updatedAt),
	};
}

/** Fetches and validates the IPO-ladder markets configured for one method. */
export async function fetchCompanyMarkets(method: PredictionIpoMethod) {
	const { fetchedAt, values } = await fetchEvents(method.data.events);
	const outcomes: Outcome[] = [];
	for (const mapping of method.data.outcomes) {
		const event = values.find((value) => value.id === mapping.event);
		const market = event?.markets.find(
			(value) =>
				isRecord(value) &&
				typeof value.groupItemTitle === "string" &&
				value.groupItemTitle === mapping.sourceTitle,
		);
		if (!event || !isRecord(market)) {
			throw new Error(`Missing expected Polymarket outcome: ${mapping.label}.`);
		}

		const selected = quote(market, mapping.label);
		const slug = text(market.slug, "market slug");
		outcomes.push({
			key: mapping.key,
			label: mapping.label,
			kind: mapping.kind,
			lower: mapping.lower,
			upper: mapping.upper,
			representativeValue:
				mapping.kind === "range" && mapping.lower == null
					? method.assumptions.lowerValue
					: mapping.key === method.upperKey
						? method.assumptions.upperValue
						: mapping.representativeValue,
			rawProbability: selected.rawProbability,
			sourceEvent: event.title,
			sourceMarket: slug,
			sourceQuestion: text(market.question, "market question"),
			selectedMethod: selected.selectedMethod,
			bid: selected.bid,
			ask: selected.ask,
			lastTrade: selected.lastTrade,
			volume: number(market.volume),
			liquidity: number(market.liquidity),
			sourceUrl: `${event.url}/${slug}`,
			sourceUpdatedAt: selected.sourceUpdatedAt ?? event.updatedAt,
			fetchedAt,
			sortOrder: mapping.sortOrder,
		});
	}

	return outcomes.sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Reads "↑$1.25T" as an upward target of 1,250,000 (millions of USD). */
function parseTarget(title: unknown) {
	const match =
		typeof title === "string"
			? /^([↑↓])\s*\$([\d.]+)([BT])$/.exec(title.trim())
			: null;
	if (!match) return null;
	return {
		direction: match[1] === "↑" ? ("up" as const) : ("down" as const),
		value: Number(match[2]) * (match[3] === "T" ? 1_000_000 : 1_000),
	};
}

/** Fetches every valuation target that is still open in the configured event. */
export async function fetchThresholdMarkets(
	method: PredictionThresholdMethod,
	participants = true,
) {
	const { fetchedAt, values } = await fetchEvents(method.data.events);
	const event = values[0];
	if (!event) throw new Error("Missing configured Polymarket event.");
	const matches = (rules: string) =>
		rules.includes("Nasdaq Private Market") &&
		includesDate(rules, method.data.deadline);
	if (!matches(event.description)) {
		throw new Error(
			"Polymarket valuation rules no longer match the configured claim.",
		);
	}

	return Promise.all(
		event.markets.flatMap((market) => {
			// A closed target was already reached, so it no longer has a live price.
			if (!isRecord(market) || market.closed === true) return [];
			const target = parseTarget(market.groupItemTitle);
			if (!target) return [];

			return [
				(async (): Promise<ThresholdObservation> => {
					const label = `${target.direction === "up" ? "Rises to" : "Falls to"} ${formatMoney(target.value)}`;
					if (!matches(text(market.description, "market rules"))) {
						throw new Error(`Polymarket rules changed for target: ${label}.`);
					}
					const selected = quote(market, label);
					const slug = text(market.slug, "market slug");
					const conditionId = text(market.conditionId, "condition ID");
					return {
						key: `${target.direction}-${target.value}`,
						label,
						...target,
						provider: method.data.provider,
						rawProbability: selected.rawProbability,
						sourceEvent: event.title,
						sourceMarket: slug,
						sourceQuestion: text(market.question, "market question"),
						selectedMethod: selected.selectedMethod,
						bid: selected.bid,
						ask: selected.ask,
						lastTrade: selected.lastTrade,
						volume: number(market.volume),
						liquidity: number(market.liquidity),
						participants: participants
							? await fetchParticipants(conditionId).catch(() => null)
							: null,
						sourceUrl: `${event.url}/${slug}`,
						sourceUpdatedAt: selected.sourceUpdatedAt ?? event.updatedAt,
						fetchedAt,
					};
				})(),
			];
		}),
	);
}

function parseRelease(event: unknown): ReleaseMarket | null {
	if (!isRecord(event) || !Array.isArray(event.markets)) return null;
	const title = optionalText(event.title);
	const slug = optionalText(event.slug);
	const tags = Array.isArray(event.tags)
		? event.tags.map((tag) => (isRecord(tag) ? tag.slug : null))
		: [];
	const lab = labs.find((lab) => lab.tags.some((tag) => tags.includes(tag)));
	// Leaves out other products, benchmark scores, and model-name markets.
	if (
		!title ||
		!slug ||
		!lab ||
		!/\bqualifying model must\b/i.test(optionalText(event.description) ?? "")
	) {
		return null;
	}

	const contracts: ReleaseContract[] = [];
	for (const market of event.markets) {
		if (!isRecord(market) || market.closed === true) continue;
		const deadline = releaseDeadline(optionalText(market.question) ?? "");
		// "Released on" events repeat the claim of a "released by" event.
		if (!deadline) return null;
		try {
			const { bid, ask, rawProbability } = quote(market, title);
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

	return {
		name: releaseName(title),
		lab: lab.slug,
		url: `https://polymarket.com/event/${slug}`,
		contracts,
	};
}

/** Discovers every open "model released by" event for the supported labs. */
export async function fetchReleaseMarkets() {
	const events: unknown[] = [];
	const limit = 100;
	for (let offset = 0; ; offset += limit) {
		const url = new URL("https://gamma-api.polymarket.com/events");
		url.searchParams.set("tag_slug", "ai-releases");
		url.searchParams.set("closed", "false");
		url.searchParams.set("limit", String(limit));
		url.searchParams.set("offset", String(offset));
		const page = await json(url.toString());
		if (!Array.isArray(page)) {
			throw new Error("Polymarket returned invalid release events.");
		}
		events.push(...page);
		if (page.length < limit) break;
	}

	return {
		fetchedAt: new Date().toISOString(),
		markets: events
			.map(parseRelease)
			.filter((market): market is ReleaseMarket => market != null),
	};
}
