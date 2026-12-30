import type { Context, Middleware } from "ovr";

/**
 * Vercel's CDN keeps a page for a day, then serves it for up to one more while
 * it fetches a new one. Most visits are from search bots, and each render reads
 * several megabytes from Polymarket. Browsers always ask again.
 */
const day = 86_400;
const cacheControl = `public, max-age=0, s-maxage=${day}, stale-while-revalidate=${day}`;

const incomplete = new WeakSet<Context>();

/** Keeps a response out of the cache because data is missing from it. */
export function skipCache(c: Context) {
	incomplete.add(c);
}

/**
 * Caches every successful response, unless its route set its own header. Pages
 * stream, so this header is sent before their data has loaded. When some of it
 * then fails, the visitor still gets the whole page, but the response ends as
 * an error, and the CDN only keeps a response that finished.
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

	c.res.headers.set("Cache-Control", cacheControl);
	if (!(c.res.body instanceof ReadableStream)) return;

	const reader = (c.res.body as ReadableStream<Uint8Array>).getReader();
	c.res.body = new ReadableStream<Uint8Array>({
		async pull(controller) {
			const { done, value } = await reader.read();
			if (!done) controller.enqueue(value);
			else if (incomplete.has(c)) {
				// Bun drops what it has not sent yet when a stream fails.
				await Bun.sleep(0);
				controller.error(new Error(`Not cached: ${c.url.pathname}`));
			} else controller.close();
		},
		cancel: (reason) => reader.cancel(reason),
	});
};
