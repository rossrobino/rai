import assert from "node:assert/strict";
import test from "node:test";
import { companyData } from "../src/server/company-data";
import {
	CompanyCatalogSchema,
	CompanySchema,
} from "../src/server/company-schema";
import {
	archivedCompanies,
	companies,
	getArchivedCompany,
} from "../src/server/companies";

test("OVR schema validates the company catalog", () => {
	const result = CompanyCatalogSchema.parse(companyData);

	assert.equal(result.issues, undefined);
	assert.deepEqual(
		companies.map((company) => company.slug),
		[
			"openai",
			"bytedance",
			"stripe",
			"databricks",
			"anduril",
			"neuralink",
			"canva",
			"perplexity",
			"epic-games",
			"kraken",
			"discord",
			"strava",
		],
	);
	assert.ok(
		companies.every(
			(company) =>
				company.methods.length > 0 &&
				company.methods.reduce((sum, method) => sum + method.weight, 0) > 0,
		),
	);
});

test("a company accepts multiple independently weighted methods", () => {
	const company = companies[0];
	const method = company?.methods[0];
	assert.ok(company && method);

	const result = CompanySchema.parse({
		...company,
		methods: [
			{ ...method, id: "market-view", weight: 1 },
			{ ...method, id: "second-view", weight: 2 },
		],
	});

	assert.equal(result.issues, undefined);
	assert.deepEqual(
		result.data?.methods.map((value) => value.weight),
		[1, 2],
	);
});

test("a company rejects a zero total method weight", () => {
	const company = companies[0];
	assert.ok(company);

	const result = CompanySchema.parse({
		...company,
		methods: company.methods.map((method) => ({ ...method, weight: 0 })),
	});

	assert.ok(result.issues);
});

test("IPO and target methods have equal weight when a company has both", () => {
	const both = companies.filter((company) => company.methods.length > 1);
	assert.deepEqual(
		both.map((company) => company.slug),
		["openai", "perplexity"],
	);
	for (const company of both) {
		assert.deepEqual(
			company.methods.map((method) => method.weight),
			[1, 1],
		);
	}
});

test("archived companies keep a page but are not estimated", () => {
	assert.equal(getArchivedCompany("anthropic")?.reason, "Now public");
	assert.equal(getArchivedCompany("openai"), undefined);
	for (const archived of archivedCompanies) {
		assert.ok(companies.every((company) => company.id !== archived.id));
	}
});

test("every company has one complete, contiguous IPO ladder", () => {
	for (const company of companies) {
		for (const method of company.methods) {
			if (method.method !== "prediction-market-ipo") continue;

			const ranges = method.data.outcomes
				.filter((market) => market.kind === "range")
				.sort((a, b) => a.sortOrder - b.sortOrder);
			const noIpo = method.data.outcomes.filter(
				(market) => market.kind === "no_ipo",
			);

			assert.equal(noIpo.length, 1, `${company.name} needs one no-IPO outcome`);
			assert.equal(
				ranges[0]?.lower,
				null,
				`${company.name} needs a lower tail`,
			);
			assert.equal(
				ranges.at(-1)?.upper,
				null,
				`${company.name} needs an upper tail`,
			);

			for (let i = 1; i < ranges.length; i += 1) {
				assert.equal(
					ranges[i - 1]?.upper,
					ranges[i]?.lower,
					`${company.name} has a gap or overlap`,
				);
			}

			for (const range of ranges) {
				assert.notEqual(range.representativeValue, null);
				if (range.lower != null) {
					assert.ok(
						range.representativeValue != null &&
							range.representativeValue >= range.lower,
					);
				}
				if (range.upper != null) {
					assert.ok(
						range.representativeValue != null &&
							range.representativeValue <= range.upper,
					);
				}
			}
		}
	}
});

test("no method depends on a market that ends in 2026", () => {
	for (const { name, methods } of companies) {
		for (const method of methods) {
			const deadline =
				method.method === "prediction-market-ipo"
					? method.assumptions.expectedDate
					: method.data.deadline;
			assert.equal(deadline, "2027-12-31", `${name} uses an expired market`);
		}
	}
});

test("every active assignment uses Polymarket", () => {
	for (const method of companies.flatMap((company) => company.methods)) {
		assert.equal(method.data.provider, "polymarket");
	}
});
