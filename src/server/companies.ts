import { companyData } from "@/server/company-data";
import {
	CompanyCatalogSchema,
	type Company,
	type CompanyMethod,
} from "@/server/company-schema";

const result = CompanyCatalogSchema.parse(companyData);
if (result.issues) {
	throw new Error(`Invalid company catalog: ${result.issues.join("; ")}`);
}

// Latest verified Rai valuation order. Keeping this explicit preserves
// per-card server streaming instead of blocking the board on every live fetch.
const ranking = [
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
];
const rank = new Map(ranking.map((slug, i) => [slug, i]));

export const companies = [...result.data].sort(
	(a, b) =>
		(rank.get(a.slug) ?? ranking.length) - (rank.get(b.slug) ?? ranking.length),
);

/** Companies Rai no longer estimates. Their recorded history stays public. */
export const archivedCompanies = [
	{
		id: "anthropic",
		slug: "anthropic",
		name: "Anthropic",
		sector: "Artificial intelligence",
		reason: "Now public",
		description:
			"Anthropic began trading on Nasdaq as ANT on November 19, 2026, so its value is now set by the stock market. Rai estimates recorded after that date did not reflect the listing.",
	},
	{
		id: "oura",
		slug: "oura",
		name: "Oura",
		sector: "Health technology",
		reason: "No open market",
		description:
			"Oura’s only valuation market covered an IPO in 2026, which did not happen. Rai will not estimate its value without a current market.",
	},
];

export type ArchivedCompany = (typeof archivedCompanies)[number];

export function getArchivedCompany(slug: string) {
	return archivedCompanies.find((company) => company.slug === slug);
}

export function getCompany(slug: string) {
	return companies.find((company) => company.slug === slug);
}

export function requireCompany(slug: string) {
	const company = getCompany(slug);
	if (!company) {
		throw new Error(`Unknown company: ${slug}`);
	}
	return company;
}

export function getCompanyMethods(company: Company) {
	return company.methods;
}

export function getCompanyMethod(company: Company, id: string) {
	return company.methods.find((method) => method.id === id);
}

export function requireCompanyMethod(company: Company, id: string) {
	const method = getCompanyMethod(company, id);
	if (!method) {
		throw new Error(`Unknown method ${id} for ${company.slug}`);
	}
	return method;
}

export type { Company, CompanyMethod };
