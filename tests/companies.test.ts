import assert from "node:assert/strict";
import { test } from "bun:test";
import { buildCatalog, graceDays } from "../src/server/companies";
import type { RecordedCompany } from "../src/server/history";
import type { DiscoveredCompany } from "../src/server/polymarket";

const now = new Date("2027-03-15T12:00:00Z");

const market = (slug: string) => ({
	slug,
	title: slug,
	url: `https://polymarket.com/event/${slug}`,
	deadline: "2027-12-31",
});

const found = (
	companies: Array<Partial<DiscoveredCompany> & { slug: string }>,
	listed: string[] = [],
) => ({
	companies: companies.map((company) => ({
		name: company.slug,
		targets: [market("targets")],
		...company,
	})),
	listed: new Set(listed),
});

const recorded = (
	slug: string,
	value: number,
	daysAgo = 0,
): RecordedCompany => {
	const observedAt = new Date(
		now.getTime() - daysAgo * 86_400_000,
	).toISOString();
	return { slug, value, observedAt, bucket: observedAt.slice(0, 10) };
};

test("a newly discovered company joins the board without configuration", () => {
	const { companies } = buildCatalog(
		found([{ slug: "newco", name: "NewCo" }]),
		[],
		now,
	);

	assert.equal(companies[0]?.name, "NewCo");
	assert.equal(companies[0]?.sector, "Private company");
	assert.deepEqual(
		companies[0]?.methods.map(({ id }) => id),
		["valuation-targets"],
	);
});

test("companies are ordered by their latest recorded value", () => {
	const { companies } = buildCatalog(
		found([{ slug: "new" }, { slug: "small" }, { slug: "large" }]),
		[recorded("small", 10), recorded("large", 20)],
		now,
	);

	assert.deepEqual(
		companies.map(({ slug }) => slug),
		["large", "small", "new"],
	);
});

test("IPO and target methods have equal weight when a company has both", () => {
	const { companies } = buildCatalog(
		found([
			{ slug: "both", ladder: market("ladder") },
			{ slug: "ipo-only", targets: [], ladder: market("ladder") },
		]),
		[],
		now,
	);

	assert.deepEqual(
		companies.map(({ methods }) =>
			methods.map(({ id, weight }) => [id, weight]),
		),
		[
			[
				["valuation-targets", 1],
				["ipo-ladder", 1],
			],
			[["ipo-ladder", 1]],
		],
	);
	assert.match(companies[1]?.description ?? "", /confidence is lower/);
});

test("a company without a market keeps its last estimate, then retires", () => {
	const last = (days: number) =>
		buildCatalog(found([]), [recorded("epic-games", 7_000, days)], now);

	const paused = last(graceDays);
	assert.equal(paused.companies[0]?.name, "Epic Games");
	assert.equal(paused.companies[0]?.last?.value, 7_000);
	assert.deepEqual(paused.companies[0]?.methods, []);
	assert.equal(paused.archived.length, 0);

	const retired = last(graceDays + 1);
	assert.equal(retired.companies.length, 0);
	assert.equal(retired.archived[0]?.name, "Epic Games");
	assert.equal(retired.archived[0]?.reason, "No valuation market");
});

test("a company leaves the board once its IPO is confirmed", () => {
	const { companies, archived } = buildCatalog(
		found([{ slug: "openai" }], ["openai"]),
		[recorded("openai", 1_000_000)],
		now,
	);

	assert.equal(companies.length, 0);
	assert.equal(archived[0]?.name, "OpenAI");
	assert.equal(archived[0]?.reason, "Now public");
});

test("estimates from before the method change are not carried forward", () => {
	const { companies, archived } = buildCatalog(
		found([]),
		[
			{
				slug: "kraken",
				value: 11_700,
				bucket: "2026-12-30",
				observedAt: "2026-12-30T12:00:00.000Z",
			},
		],
		new Date("2027-01-02T12:00:00Z"),
	);

	assert.equal(companies.length, 0);
	assert.equal(archived.length, 1);
});
