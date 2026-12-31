import { Schema } from "ovr";

const RoadmapItemSchema = Schema.object({
	id: Schema.string()
		.min(1)
		.refine(
			(value) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value),
			"Expected a lowercase, hyphenated roadmap identifier",
		),
	stage: Schema.enum(["foundation", "coverage", "instruments"]),
	status: Schema.enum(["underway", "candidate", "permission-gated", "concept"]),
	title: Schema.string().min(1),
	summary: Schema.string().min(1),
	points: Schema.array(Schema.string().min(1)).refine(
		(points) => points.length > 0,
		"Expected at least one roadmap detail",
	),
});

const RoadmapSchema = Schema.array(RoadmapItemSchema).refine(
	(items) =>
		items.length > 0 &&
		new Set(items.map((item) => item.id)).size === items.length,
	"Expected a non-empty roadmap with unique item identifiers",
);

const result = RoadmapSchema.parse([
	{
		id: "method-calibration",
		stage: "foundation",
		status: "underway",
		title: "Calibrate method accuracy",
		summary:
			"Measure how close each estimate came to what later happened: financings, tender offers, IPOs, and model releases.",
		points: [
			"Release dates are scored under Releases. Add GPU prices and IPO dates as their markets settle.",
			"Define comparable reference outcomes and preserve the model version used for every forecast.",
			"Compare IPO-ladder and valuation-target errors out of sample rather than assuming equal accuracy.",
			"Replace judgment-based weights only after the evidence is large enough to support calibration.",
		],
	},
	{
		id: "historical-evidence",
		stage: "foundation",
		status: "underway",
		title: "Expand the historical evidence record",
		summary:
			"Make past estimates reproducible and show how market inputs, assumptions, and Rai outputs changed over time.",
		points: [
			"Retain source quotes, fitted probabilities, model assumptions, and calculation versions together.",
			"Increase observation frequency when infrastructure and provider terms permit it.",
			"Publish enough history to distinguish an actual trend from a small number of snapshots.",
		],
	},
	{
		id: "correct-optimism",
		stage: "foundation",
		status: "candidate",
		title: "Correct for optimistic markets",
		summary:
			"In 2026, AI models shipped later than the odds implied. Rai shows those odds as they are, and could adjust for a lean that lasts.",
		points: [
			"Wait for enough settled markets to tell a lasting lean from a few late launches.",
			"Test a correction on releases it was not fitted to.",
			"Always show the market’s own date next to a corrected one.",
		],
	},
	{
		id: "second-source",
		stage: "coverage",
		status: "candidate",
		title: "Confirm events from a second source",
		summary:
			"Rai learns that a company went public, or a model shipped, only from Polymarket. Some events never appear there.",
		points: [
			"Detect IPOs of companies that are missing from Polymarket’s IPO list, such as Kraken and Neuralink.",
			"Close a company or model on the day it happens instead of when its markets do.",
		],
	},
	{
		id: "more-estimates",
		stage: "coverage",
		status: "candidate",
		title: "Estimate more kinds of questions",
		summary:
			"Apply the same methods to other questions that markets price at several levels or deadlines, as Rai now does for GPU rental prices.",
		points: [
			"Prefer questions with a complete set of outcomes, clear rules, and enough trading to mean something.",
			"Document the method for each new kind of estimate before publishing it.",
		],
	},
	{
		id: "kalshi-access",
		stage: "coverage",
		status: "permission-gated",
		title: "Evaluate Kalshi as an additional market source",
		summary:
			"Revisit Kalshi only after its data-access, display, attribution, redistribution, and commercial-use requirements are clear for Rai.",
		points: [
			"Obtain written permission or rely on published terms that clearly cover the intended use.",
			"Map contracts only when their resolution rules and valuation targets are comparable to an existing method.",
			"Avoid counting the same underlying prediction twice when venues share information or nearly identical contracts.",
		],
	},
	{
		id: "independent-evidence",
		stage: "coverage",
		status: "candidate",
		title: "Add independent evidence families",
		summary:
			"Test inputs that do not originate from the same prediction-market information set.",
		points: [
			"Evaluate financing rounds, tender offers, secondary transactions, revenue, and comparable-company evidence.",
			"Define a separate schema and uncertainty model for each evidence family.",
			"Combine families only when their valuation basis and calculation date are comparable.",
		],
	},
	{
		id: "rai-stone",
		stage: "instruments",
		status: "concept",
		title: "Research an investable Rai Stone",
		summary:
			"Explore a company-specific instrument whose reference value follows a transparent basket of prediction-market positions and Rai’s published valuation rules.",
		points: [
			"Specify collateral, position sizing, rebalancing, settlement, fees, and a reproducible reference net asset value.",
			"Measure tracking error between the prediction-market position basket and the Rai valuation estimate.",
			"Resolve securities, derivatives, market-access, custody, liquidity, counterparty, tax, and investor-protection requirements with qualified counsel and licensed partners.",
			"An OpenAI Rai Stone would reference a model and position basket; it would not represent shares or ownership in OpenAI.",
		],
	},
]);

if (result.issues) {
	throw new Error(`Invalid public roadmap: ${result.issues.join("; ")}`);
}

export const roadmapItems = result.data;
export type RoadmapItem = (typeof roadmapItems)[number];

/** What Rai has shipped, latest first, dated by when it went live. */
export const shipped: Array<{ date: string; title: string; summary: string }> =
	[
		{
			date: "2026-12-31",
			title: "Product releases",
			summary:
				"When products such as Tesla’s Optimus and the next iPhone may be out, beside the AI models.",
		},
		{
			date: "2026-12-31",
			title: "Accuracy",
			summary:
				"How past forecasts of AI model releases compared with what happened, and how often the odds came true.",
		},
		{
			date: "2026-12-31",
			title: "IPO dates",
			summary: "When private companies may go public, beside their valuations.",
		},
		{
			date: "2026-12-31",
			title: "How forecasts have moved",
			summary:
				"Release dates and GPU prices show what the markets expected a week or a month ago.",
		},
		{
			date: "2026-12-31",
			title: "Daily forecasts",
			summary:
				"Rai saves every expected release date and GPU price once a day, so its forecasts can later be compared with what happened.",
		},
		{
			date: "2026-12-31",
			title: "GPU rental prices",
			summary:
				"What an hour on an AI chip may cost, month by month, with a likely range.",
		},
		{
			date: "2026-12-30",
			title: "A row for every line of models",
			summary:
				"A lab on the release timeline opens to a row for each line, such as Opus or Astra. It covers the past year from the labs’ own release notes.",
		},
		{
			date: "2026-12-30",
			title: "Release timeline",
			summary:
				"What each AI lab released lately and may release next, on one page. Companies that are also AI labs list their upcoming models.",
		},
		{
			date: "2026-12-30",
			title: "Rai Index chart",
			summary:
				"Every company on the board against the average of all of them, starting at 100.",
		},
		{
			date: "2026-12-30",
			title: "Illustrated methodology",
			summary:
				"One page explains how every value and date is calculated, with drawings made by the same code as the estimates.",
		},
		{
			date: "2026-12-30",
			title: "Faster pages",
			summary:
				"Pages start to appear while their markets are still loading, and are cached for a day.",
		},
		{
			date: "2026-12-30",
			title: "New design",
			summary:
				"Plain black-and-white lists, a home page for every kind of estimate, and a new share image.",
		},
		{
			date: "2026-12-30",
			title: "Coverage that maintains itself",
			summary:
				"Rai finds companies and their markets on its own, instead of from a list kept by hand. Companies leave when they go public or lose their markets, and keep their history.",
		},
		{
			date: "2026-12-30",
			title: "Daily data checks",
			summary:
				"A status page lists anything that needs attention, such as a company that lost its market or a missed snapshot.",
		},
		{
			date: "2026-12-30",
			title: "Estimates that can fall",
			summary:
				"Values use markets on both rises and falls through 2027, so an estimate can follow a company down as well as up.",
		},
		{
			date: "2026-12-30",
			title: "AI model release dates",
			summary:
				"Expected dates for the next models from the major AI labs, in chronological order.",
		},
		{
			date: "2026-08-11",
			title: "QQQ benchmark",
			summary:
				"A company’s performance can be compared with the Nasdaq-100 fund.",
		},
		{
			date: "2026-08-11",
			title: "Rai Index comparison",
			summary:
				"A company’s performance can be compared with the average of the other companies.",
		},
		{
			date: "2026-08-11",
			title: "Volatility",
			summary: "How much a company’s estimate has moved from day to day.",
		},
		{
			date: "2026-08-06",
			title: "Daily change",
			summary:
				"How far each estimate moved since the previous day, on the list and on company pages.",
		},
		{
			date: "2026-08-06",
			title: "Public roadmap",
			summary: "This page.",
		},
		{
			date: "2026-08-04",
			title: "Valuation API",
			summary:
				"Every estimate, with its methods and market prices, as JSON at /api/companies.",
		},
		{
			date: "2026-07-31",
			title: "Daily valuation history",
			summary:
				"Rai records every estimate once a day and charts it on the company’s page.",
		},
		{
			date: "2026-07-30",
			title: "More companies",
			summary:
				"Coverage grew to more of the private companies with markets on Polymarket.",
		},
		{
			date: "2026-07-30",
			title: "Private-company valuations",
			summary:
				"The first version of Rai: what private companies are worth, estimated from prediction-market prices.",
		},
	];
