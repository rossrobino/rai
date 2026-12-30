import { dangerouslyDeleteByTag, waitUntil } from "@vercel/functions";
import type { Context, Middleware } from "ovr";

/**
 * Vercel's CDN keeps a page for a day, then serves it for up to one more while
 * it fetches a new one. Most visits are from search bots, and each render reads
 * several megabytes from Polymarket. Browsers always ask again.
 */
const day = 86_400;
const cacheControl = `public, max-age=0, s-maxage=${day}, stale-while-revalidate=${day}`;

/** How long after a page is sent the CDN has surely stored it. */
const settle = 2_000;

const incomplete = new WeakSet<Context>();

/** Keeps a response out of the cache because data is missing from it. */
export function skipCache(c: Context) {
	incomplete.add(c);
}

/**
 * Caches every successful response, unless its route set its own header. Pages
 * stream, so this header is sent before their data has loaded. When some of it
 * then fails, the page is deleted from the CDN once it has been stored.
 */
export const cache: Middleware = async (c, next) => {
	await next();
	if (
		c.res.body === undefined ||
		(c.res.status ?? 200) !== 200 ||
		c.res.headers.has("Cache-Control") ||
		incomplete.has(c)
	) {
		return;
	}

	const tag = encodeURIComponent(c.url.pathname);
	c.res.headers.set("Cache-Control", cacheControl);
	c.res.headers.set("Vercel-Cache-Tag", tag);
	if (!(c.res.body instanceof ReadableStream)) return;

	c.res.body = (c.res.body as ReadableStream<Uint8Array>).pipeThrough(
		new TransformStream({
			flush() {
				if (!incomplete.has(c)) return;
				waitUntil(Bun.sleep(settle).then(() => dangerouslyDeleteByTag(tag)));
			},
		}),
	);
};
