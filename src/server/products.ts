import type { PastRelease } from "@/server/releases";

/**
 * Companies whose products are on the releases page, matched to events by
 * Polymarket tag. AI models have a list of their own in `releases.ts`.
 */
export const makers = [
	{ slug: "tesla", name: "Tesla", tag: "tesla" },
	{ slug: "apple", name: "Apple", tag: "apple" },
	{ slug: "nvidia", name: "NVIDIA", tag: "nvidia" },
	{ slug: "rockstar", name: "Rockstar", tag: "gta-vi" },
	{ slug: "openai", name: "OpenAI", tag: "openai" },
];

/** Things that are launched or shipped but are not a product to wait for. */
const ignored =
	/\b(?:trailer|video|product line|robotaxis?|token|coin|china|approves?|resumes?)\b/i;

const forms = [
	/^will .+? (?:release|launch|ship) (.+)$/i,
	/^.+? (?:releases|launches|ships) (.+)$/i,
	/^(.+?) (?:released|launched|delivered|shipments begin)$/i,
];

/**
 * Reads the product from an event such as "Will Tesla release Optimus by...?"
 * or "NVIDIA RTX 6090 released by...?". Returns null for other events.
 */
export function productName(title: string, maker: string) {
	const claim = /^(.+?) (?:by|before)\b[^?]*\?$/i.exec(title.trim())?.[1];
	if (!claim || ignored.test(claim)) return null;
	const product = forms
		.map((form) => form.exec(claim)?.[1])
		.find((match) => match != null)
		?.replace(new RegExp(`^${maker} `, "i"), "")
		.replace(/^(?:an?|the) /i, "");
	if (!product) return null;
	// "iPhone 18" keeps its own capitals.
	return /^[a-z][A-Z]/.test(product)
		? product
		: product.charAt(0).toUpperCase() + product.slice(1);
}

/**
 * Products released since January 2026, on the day Polymarket confirmed them.
 * Later ones are added from closed markets.
 */
export const productHistory: PastRelease[] = [
	{ name: "GTA VI", lab: "rockstar", date: "2026-11-19" },
	{ name: "Foldable iPhone", lab: "apple", date: "2026-10-23" },
	{ name: "AirTag 2", lab: "apple", date: "2026-01-26" },
];
