import assert from "node:assert/strict";
import { test } from "bun:test";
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

test("a page that lost its data is sent whole, then fails to finish", async () => {
	const reader = (await get("/failed")).body?.getReader();
	assert.ok(reader);
	let page = "";
	const decoder = new TextDecoder();
	await assert.rejects(async () => {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			page += decoder.decode(value, { stream: true });
		}
	}, /Not cached/);
	assert.match(page, /Unavailable\.[\s\S]*Footer\./);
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
