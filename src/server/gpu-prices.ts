import { eventSlug, type OddsHistory } from "@/server/forecast-history";
import { monotone } from "@/server/model";

export interface GpuContract {
	/** US dollars per GPU-hour. */
	price: number;
	/** The chance that the month's average price is above `price`. */
	rawProbability: number;
	bid: number | null;
	ask: number | null;
	volume: number | null;
}

export interface GpuMarket {
	chip: string;
	/** The month whose average price the market settles on, such as "2027-06". */
	month: string;
	url: string;
	contracts: GpuContract[];
}

export type GpuPrice = NonNullable<ReturnType<typeof estimateGpuPrice>>;
export type GpuForecast = ReturnType<typeof forecastGpuPrices>[number];

/** Reads "B200 average rental price in June 2027?". */
export function gpuTitle(title: string) {
	const match = /^(.+?) average rental price in ([A-Z][a-z]+ \d{4})\?$/.exec(
		title.trim(),
	);
	const [, chip, label] = match ?? [];
	const date = new Date(`1 ${label} UTC`);
	return chip && label && Number.isFinite(date.getTime())
		? { chip, label, month: date.toISOString().slice(0, 7) }
		: null;
}

/** Reads the price from "... be above $14.00?". */
export function gpuPrice(question: string) {
	const match = /\bbe above \$(\d[\d,]*(?:\.\d+)?)\?$/.exec(question.trim());
	const price = Number(match?.[1]?.replaceAll(",", ""));
	return Number.isFinite(price) && price > 0 ? price : null;
}

/**
 * Converts "average price above" contracts into a price distribution. A price
 * is null when the contracts do not reach that far. Returns null without a
 * middle price.
 */
export function estimateGpuPrice(market: GpuMarket) {
	const sorted = market.contracts.toSorted((a, b) => a.price - b.price);
	// A higher price can never be more likely, so the fit is non-increasing.
	const fitted = monotone(sorted.map(({ rawProbability }) => rawProbability));

	const priceAt = (chance: number) => {
		// The average price is certain to be above zero.
		let previous = { price: 0, chance: 1 };
		for (const [i, { price }] of sorted.entries()) {
			const current = { price, chance: fitted[i] ?? 0 };
			if (current.chance <= chance) {
				const share =
					(previous.chance - chance) / (previous.chance - current.chance);
				return previous.price + share * (current.price - previous.price);
			}
			previous = current;
		}
		return null;
	};

	const median = priceAt(0.5);
	if (median == null) return null;
	const { chip, month, url } = market;
	return { chip, month, url, low: priceAt(0.75), median, high: priceAt(0.25) };
}

/** The first moment of the month after this one. */
export function monthEnd(month: string) {
	const [year = 0, number = 0] = month.split("-").map(Number);
	return Date.UTC(year, number);
}

/** A line of monthly prices for each chip, cheapest chip first. */
export function forecastGpuPrices(markets: GpuMarket[], now = new Date()) {
	const prices = markets
		.map(estimateGpuPrice)
		.filter((price) => price != null)
		.map((price) => ({ ...price, past: monthEnd(price.month) <= +now }))
		.sort((a, b) => a.month.localeCompare(b.month));

	return [...Map.groupBy(prices, ({ chip }) => chip)]
		.map(([chip, all]) => ({
			chip,
			prices: all.filter(
				({ month }, i) => all.findIndex((other) => other.month === month) === i,
			),
		}))
		.filter(({ prices }) => prices.filter(({ past }) => !past).length > 1)
		.map(({ chip, prices }) => ({
			chip,
			prices,
			/** The month in progress, or the next one with a market. */
			current: prices.find(({ past }) => !past)!,
			last: prices.at(-1)!,
		}))
		.sort((a, b) => a.current.median - b.current.median);
}

/** What the markets expected on an earlier day, for the months open today. */
export function earlierGpuPrices(
	markets: GpuMarket[],
	history: OddsHistory,
	day: string,
) {
	return markets
		.map((market) =>
			estimateGpuPrice({
				...market,
				contracts: history(eventSlug(market.url), day).map(
					({ key, rawProbability }) => ({
						price: Number(key),
						rawProbability,
						bid: null,
						ask: null,
						volume: null,
					}),
				),
			}),
		)
		.filter((price) => price != null)
		.sort((a, b) => a.month.localeCompare(b.month));
}

export function formatGpuPrice(price: number) {
	return `$${price.toFixed(2)}`;
}

export function formatMonth(month: string, style: "short" | "long" = "short") {
	return new Intl.DateTimeFormat("en-US", {
		month: style,
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(`${month}-01T00:00:00Z`));
}
