import assert from "node:assert/strict";
import test from "node:test";
import type { PredictionIpoMethod } from "../src/server/company-schema";
import { fetchCompanyMarkets } from "../src/server/polymarket";

const method = (slug: string) =>
	({
		data: {
			events: [
				{ id: slug, slug, url: "", api: `https://test.invalid/${slug}` },
			],
			outcomes: [],
		},
	}) as unknown as PredictionIpoMethod;

const answer = (slug: string) =>
	Response.json({ slug, title: "Title", description: "Rules", markets: [] });

test("a failed Polymarket request is tried once more, and no more than that", async (t) => {
	const statuses = [503, 200, 503, 503];
	const mock = t.mock.method(globalThis, "fetch", async (input: string) =>
		statuses.shift() === 200
			? answer(input.split("/").at(-1) ?? "")
			: new Response(null, { status: 503 }),
	);

	// the second try answers, so any error is about the empty test event
	await fetchCompanyMarkets(method("recovers")).catch((error: Error) =>
		assert.doesNotMatch(error.message, /HTTP 503/),
	);
	assert.equal(mock.mock.callCount(), 2);

	await assert.rejects(fetchCompanyMarkets(method("down")), /HTTP 503/);
	assert.equal(mock.mock.callCount(), 4);
});
