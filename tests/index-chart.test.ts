import assert from "node:assert/strict";
import { test } from "bun:test";
import { rebase } from "../src/client/history/index-chart";
import { buildIndex, peerIndex } from "../src/server/history";

const runs = [
	{ a: 10, b: 100 },
	{ a: 11, b: 100 },
	// Methods change here, which halves both values.
	{ a: 5, b: 50 },
	{ a: 5.5, b: 50, c: 7 },
	{ a: 5.5, b: 50, c: 14 },
].map((values, i) => ({
	observedAt: `2026-12-${28 + i}`,
	revised: i === 2,
	values: Object.entries(values).map(([companyId, value]) => ({
		companyId,
		value,
	})),
}));

test("the index covers every company and skips method changes", () => {
	const history = buildIndex(runs);
	assert.equal(history.revision, 2);
	assert.deepEqual(
		history.index,
		peerIndex(runs).map(({ value }) => Math.round((value ?? 0) * 100) / 100),
	);
	assert.deepEqual(history.companies, [
		{ slug: "a", values: [100, 110, 110, 121, 121] },
		{ slug: "b", values: [100, 100, 100, 100, 100] },
		{ slug: "c", values: [null, null, null, 100, 200] },
	]);
	assert.equal(buildIndex(runs.slice(0, 2)).revision, -1);
});

test("a timeframe restarts at 100, and later companies start on the index", () => {
	const history = buildIndex(runs);
	const source = {
		...history,
		companies: history.companies.map((line) => ({ ...line, name: line.slug })),
	};
	const all = rebase(source, 0);
	assert.equal(all.index[0], 100);
	assert.equal(all.companies[2]?.[3], all.index[3]);

	const recent = rebase(source, 3);
	assert.deepEqual(recent.index.slice(0, 4), [null, null, null, 100]);
	assert.deepEqual(
		recent.companies.map((values) => values[3]),
		[100, 100, 100],
	);
	assert.equal(recent.companies[2]?.[4], 200);
});
