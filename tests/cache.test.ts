import assert from "node:assert/strict";
import { afterEach, mock, spyOn, test } from "bun:test";
import { App, Route, type Context } from "ovr";
import { jsx } from "ovr/jsx-runtime";
import { cache, skipCache } from "../src/server/cache";

const daily = "public, max-age=0, s-maxage=86400, stale-while-revalidate=86400";

/** Fails to load its data after the page has started to stream. */
async function Failed(_props: object, c: Context) {
	await Bun.sleep(1);
	skipCache(c);
	return "Unavailable.";
}

const app = new App();
app.use(
	cache,
	Route.get("/page").use(() => jsx("p", { children: "Loaded." })),
	Route.get("/failed").use(() => [
		jsx("p", { children: jsx(Failed, {}) }),
		jsx("p", { children: "Footer." }),
	]),
	Route.get("/partial").use((c) => {
		skipCache(c);
		return c.json({});
	}),
	Route.get("/private").use((c) => {
		c.res.headers.set("Cache-Control", "private, no-store");
		return c.json({});
	}),
	Route.get("/error").use((c) => c.json({}, 502)),
);

const get = (path: string, accept = "text/html") =>
	app.fetch(new Request(`https://rai.test${path}`, { headers: { accept } }));

test("a finished page is cached for a day, apart from its Markdown", async () => {
	for (const accept of ["text/html", "text/markdown"]) {
		const response = await get("/page", accept);
		assert.equal(response.headers.get("Cache-Control"), daily);
		assert.match(response.headers.get("Vary") ?? "", /Accept/i);
		assert.match(await response.text(), /Loaded\./);
	}
});

const context = Symbol.for("@vercel/request-context");

/** Stands in for Vercel, and collects the tags that were deleted. */
function vercel() {
	const deleted: unknown[] = [];
	const waiting: Promise<unknown>[] = [];
	Reflect.set(globalThis, context, {
		get: () => ({
			waitUntil: (promise: Promise<unknown>) => waiting.push(promise),
			purge: {
				dangerouslyDeleteByTag: async (tag: string) => deleted.push(tag),
			},
		}),
	});
	return { deleted, done: () => Promise.all(waiting) };
}

afterEach(() => {
	mock.restore();
	Reflect.deleteProperty(globalThis, context);
});

test("a page that lost its data is sent whole, then deleted from the CDN", async () => {
	spyOn(Bun, "sleep").mockImplementation(
		() => new Promise((resolve) => setTimeout(resolve, 1)),
	);
	const { deleted, done } = vercel();

	const page = await get("/page");
	await page.text();
	const failed = await get("/failed");
	assert.match(await failed.text(), /Unavailable\.[\s\S]*Footer\./);
	await done();

	assert.equal(failed.headers.get("Vercel-Cache-Tag"), "%2Ffailed");
	assert.deepEqual(deleted, ["%2Ffailed"]);
});

test("errors, partial data, and private responses are not cached", async () => {
	for (const path of ["/partial", "/error", "/missing"]) {
		assert.equal((await get(path)).headers.get("Cache-Control"), null, path);
	}
	assert.equal(
		(await get("/private")).headers.get("Cache-Control"),
		"private, no-store",
	);
});
