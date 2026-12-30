import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "bun:test";
import { roadmapItems, shipped } from "../src/server/roadmap";

const routes = await readFile(
	new URL("../src/server/routes.tsx", import.meta.url),
	"utf8",
);

test("the public roadmap has unique, validated workstreams", () => {
	assert.equal(roadmapItems.length, 8);
	assert.equal(
		new Set(roadmapItems.map((item) => item.id)).size,
		roadmapItems.length,
	);
	assert.deepEqual(
		new Set(roadmapItems.map((item) => item.stage)),
		new Set(["foundation", "coverage", "instruments"]),
	);
});

test("the roadmap preserves provider permissions as an explicit gate", () => {
	const kalshi = roadmapItems.find((item) => item.id === "kalshi-access");

	assert.equal(kalshi?.status, "permission-gated");
	assert.match(kalshi?.summary ?? "", /data-access, display, attribution/);
});

test("the Rai Stone remains a clearly bounded research concept", () => {
	const stone = roadmapItems.find((item) => item.id === "rai-stone");

	assert.equal(stone?.status, "concept");
	assert.ok(
		stone?.points.some((point) => /would not represent shares/.test(point)),
	);
	assert.match(routes, /No Rai Stone exists today\./);
	assert.match(
		routes,
		/not a\s+product\s+announcement,\s+offering,\s+or\s+launch\s+schedule/,
	);
});

test("the roadmap is a public OVR route in the primary navigation", () => {
	assert.match(routes, /export const roadmap = Route\.get\("\/roadmap"/);
	assert.match(
		routes,
		/<roadmap\.Anchor[^>]*>\s*Roadmap\s*<\/roadmap\.Anchor>/,
	);
	assert.match(routes, /title="Roadmap"/);
	assert.match(routes, /description="Rai’s public roadmap/);
});

test("shipped work is dated and listed latest first", () => {
	const dates = shipped.map(({ date }) => date);
	assert.deepEqual(dates, dates.toSorted().reverse());
	assert.equal(dates.at(-1), "2026-07-30");
	assert.equal(new Set(shipped.map(({ title }) => title)).size, shipped.length);
	for (const { date } of shipped) {
		assert.equal(new Date(date).toISOString().slice(0, 10), date);
	}
});
