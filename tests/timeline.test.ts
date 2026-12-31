import assert from "node:assert/strict";
import { test } from "bun:test";
import { Render } from "ovr";
import { jsx } from "ovr/jsx-runtime";
import { releaseHistory } from "../src/server/release-history";
import { parsePastRelease } from "../src/server/polymarket";
import {
	estimateRelease,
	labs,
	mergeReleases,
	releaseFamily,
	releaseNotes,
	releaseVersion,
	type Release,
} from "../src/server/releases";
import {
	assignLanes,
	assignVersions,
	joinDots,
	Timeline,
	timelineRows,
	timelineStart,
} from "../src/server/timeline";

const now = new Date("2026-12-30T17:00:00Z");

function event(title: string, markets: object[], tag = "openai") {
	return {
		title,
		tags: [{ slug: tag }],
		markets: markets.map((market) => ({
			closed: true,
			outcomes: '["Yes", "No"]',
			outcomePrices: '["1", "0"]',
			...market,
		})),
	};
}

function upcoming(lab: string, prices: Array<[string, number]>): Release {
	const release = estimateRelease(
		{
			name: "Model 2+",
			lab,
			url: "",
			contracts: prices.map(([deadline, rawProbability]) => ({
				deadline,
				rawProbability,
				bid: null,
				ask: null,
				volume: null,
			})),
		},
		now,
	);
	assert.ok(release);
	return release;
}

test("market rules name earlier releases with their dates", () => {
	assert.deepEqual(
		releaseNotes(
			"For example, GPT Astra 7 would qualify. GPT-6.2 Astra (released November 17, 2026), including any rollout, will not qualify.",
		),
		[{ name: "GPT-6.2 Astra", date: "2026-11-17" }],
	);
	assert.deepEqual(
		releaseNotes(
			"Versions of 4.0 or below, such as Mistral Large 4 (released in public preview on October 6, 2026), will not. DeepSeek-V4.1-Flash (released September 10, 2026) will not.",
		),
		[
			{ name: "Mistral Large 4", date: "2026-10-06" },
			{ name: "DeepSeek-V4.1-Flash", date: "2026-09-10" },
		],
	);
	assert.deepEqual(releaseNotes("Models (released before 2026) count."), []);
});

test("a settled market gives the day of a release", () => {
	assert.deepEqual(
		parsePastRelease(
			event("Next GPT Terra (5.7+) released on...?", [
				{
					question:
						"Will the next GPT Terra model (5.7+) be released on October 25, 2026?",
					outcomePrices: '["0", "1"]',
				},
				{
					question:
						"Will the next GPT Terra model (5.7+) be released on October 26, 2026?",
				},
			]),
		),
		{ exact: true, name: "GPT Terra 5.7+", lab: "openai", date: "2026-10-26" },
	);
	// The earliest deadline to settle was confirmed on the evening of the 9th.
	assert.deepEqual(
		parsePastRelease(
			event("GPT-Bidi-1 released by...?", [
				{ closedTime: "2026-07-11 04:09:11+00" },
				{ closedTime: "2026-07-10 03:09:11.5+00" },
			]),
		),
		{ exact: false, name: "GPT-Bidi-1", lab: "openai", date: "2026-07-09" },
	);
});

test("markets that settled without a release are left out", () => {
	for (const settled of [
		event("Next Grok Model (4.8+) released on...?", [
			{
				question:
					"Will there be no next Grok model (4.8+) release by November 30, 2026?",
			},
		]),
		event("Next Grok Model (4.8+) released by...?", [
			{ outcomePrices: '["0", "1"]', closedTime: "2026-12-01 07:03:00+00" },
		]),
		event("New model released before IPO?", [
			{ closedTime: "2026-12-01 07:03:00+00" },
		]),
		event("Skydive available on Windows by...?", [
			{ closedTime: "2026-12-01 07:03:00+00" },
		]),
	]) {
		assert.equal(parsePastRelease(settled), null, settled.title);
	}
});

test("one release reported by several markets is listed once", () => {
	const lab = "openai";
	const names = (found: Array<[string, string]>) =>
		mergeReleases(found.map(([name, date]) => ({ name, date, lab }))).map(
			({ name }) => name,
		);
	assert.deepEqual(
		names([
			["GPT-6 Astra", "2026-09-04"],
			["OpenAI's Astra", "2026-09-04"],
			["GPT-6", "2026-09-05"],
			["GPT-6 Sol", "2026-09-22"],
			["GPT Luna 5.7+", "2026-09-22"],
			["GPT Sol 5.7+", "2026-09-22"],
			["GPT Sol 6.1+", "2026-09-29"],
		]),
		["GPT Sol 6.1+", "GPT Luna 5.7+", "GPT-6 Sol", "GPT-6 Astra"],
	);
});

test("markets do not repeat a release that is already known", () => {
	const known = [
		{ name: "Gemini 3.6 Flash", lab: "google", date: "2026-07-21" },
		{ name: "Gemini 3.5 Flash-Lite", lab: "google", date: "2026-07-21" },
		{ name: "Qwen3.8-Flash", lab: "alibaba", date: "2026-08-26" },
		{ name: "Muse Wonder", lab: "meta", date: "2026-10-12" },
	];
	const names = mergeReleases(
		[
			// Confirmed two days late, under a code name, and a new release.
			{ name: "Alibaba Qwen Flash 3.8+", lab: "alibaba", date: "2026-08-28" },
			{ name: "Meta's Watermelon", lab: "meta", date: "2026-10-12" },
			{ name: "Muse Spark 1.4+", lab: "meta", date: "2027-02-01" },
		],
		known,
	).map(({ name }) => name);
	assert.deepEqual(names, [
		"Muse Spark 1.4+",
		"Muse Wonder",
		"Qwen3.8-Flash",
		"Gemini 3.5 Flash-Lite",
		"Gemini 3.6 Flash",
	]);
});

test("the release history has valid labs, days, and unique models", () => {
	const seen = new Set<string>();
	for (const { name, lab, date } of releaseHistory) {
		assert.ok(
			labs.some(({ slug }) => slug === lab),
			lab,
		);
		assert.equal(new Date(date).toISOString().slice(0, 10), date);
		assert.ok(date >= "2026-01-01" && date <= "2026-12-30", name);
		assert.ok(!seen.has(name), name);
		seen.add(name);
	}
});

test("each model belongs to a line of its lab", () => {
	const family = (name: string, slug: string) => {
		const lab = labs.find((lab) => lab.slug === slug);
		assert.ok(lab);
		return releaseFamily(name, lab);
	};
	assert.equal(family("Claude Opus 5.7+", "anthropic"), "Opus");
	assert.equal(family("Claude 6", "anthropic"), "Claude");
	assert.equal(family("GPT-6.3 Astra", "openai"), "Astra");
	assert.equal(family("GPT-5.3-Codex", "openai"), "GPT");
	assert.equal(family("Gemini 3.5 Flash-Lite", "google"), "Flash-Lite");
	assert.equal(family("Gemini Flash 3.9+", "google"), "Flash");
	assert.equal(family("General-purpose Gemini", "google"), "Gemini");
	assert.equal(family("Kimi K3.1 Pro Highspeed", "moonshot"), "Pro");
	assert.equal(family("MAI-Thinking-1", "microsoft"), "MAI");
	assert.equal(family("Ergo-1.0", "amazon"), "Ergo");
	assert.equal(family("Nova 3+", "amazon"), "Nova");
	// A line that Rai has not seen before is named after the model.
	assert.equal(family("Gemini Krypton", "google"), "Krypton");
});

test("versions label the dots that have room", () => {
	assert.equal(releaseVersion("Claude Opus 5.7+"), "5.7+");
	assert.equal(releaseVersion("DeepSeek-V4.1-Flash-1017"), "4.1");
	assert.equal(releaseVersion("Gemini Helium"), "");
	assert.deepEqual(
		assignVersions([
			{ x: 10, name: "GPT-5.6 Sol" },
			{ x: 48, name: "GPT-6 Sol" },
			{ x: 49, name: "GPT-6.1 Sol" },
		]),
		["5.6", "", "6.1"],
	);
});

test("the timeline places releases on a shared axis around today", () => {
	assert.equal(timelineStart(now).toISOString(), "2026-01-01T00:00:00.000Z");
	const { groups, months, today } = timelineRows(
		[
			{ name: "Old", lab: "openai", date: "2025-12-31" },
			{ name: "GPT-6 Sol", lab: "openai", date: "2026-09-22" },
			{ name: "GPT-6 Sol 2", lab: "openai", date: "2026-09-22" },
		],
		[
			upcoming("openai", [
				["2027-01-31", 0.6],
				["2027-02-28", 0.7],
			]),
			upcoming("meta", [["2027-01-31", 0.2]]),
		],
		now,
	);
	assert.deepEqual(
		months.map(({ label }) => label).join(" "),
		"2026 Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec 2027 Feb Mar Apr May Jun",
	);
	assert.deepEqual(
		groups.map(({ lab, rows }) => [lab, rows.map(({ family }) => family)]),
		[
			["OpenAI", ["GPT", "Sol"]],
			["Meta", ["Muse"]],
		],
	);
	const [gpt, sol] = groups[0]?.rows ?? [];
	const [a, b] = sol?.dots ?? [];
	assert.equal(a?.x, b?.x);
	assert.notEqual(a?.lane, b?.lane);
	const next = gpt?.dots[0];
	assert.ok(a && next?.window && a.x < today && next.x > today);
	assert.ok(next.window[0] < next.x && next.window[1] > next.x);
	// Meta's only model has no expected date, so it is an arrow at the end.
	assert.equal(groups[1]?.line[0]?.later, true);
});

test("dots that would overlap use separate lanes", () => {
	assert.deepEqual(assignLanes([10, 10, 11, 20, 50]), [0, 1, 2, 0, 0]);
});

test("a lab's single line joins dots that would overlap", () => {
	const dot = (name: string, x: number, expected = false) => ({
		name,
		x,
		date: "2026-07-09",
		window: expected ? ([x, x] as const) : null,
	});
	assert.deepEqual(
		joinDots([
			dot("Sol", 10),
			dot("Terra", 10),
			dot("Luna", 11),
			dot("Astra", 30),
			// A release and an expected date are never the same dot.
			dot("Next", 30.5, true),
		]).map(({ x, expected, dots }) => [x, expected, dots.length]),
		[
			[10, false, 3],
			[30, false, 1],
			[30.5, true, 1],
		],
	);
});

test("each row is described in words", async () => {
	const markup = await new Render({
		markup: jsx(Timeline, {
			now,
			past: [
				{ name: "GPT-6 Sol", lab: "openai", date: "2026-09-22" },
				{ name: "GPT-6 Luna", lab: "openai", date: "2026-09-22" },
			],
			upcoming: [
				{
					...upcoming("openai", [["2027-01-31", 0.6]]),
					name: "GPT Sol 6.3+",
				},
			],
		}),
	}).string();
	assert.match(
		markup,
		/aria-label="OpenAI Sol: last released GPT-6 Sol on Sep 22, 2026; next may be GPT Sol 6\.3\+, around Jan \d+, 2027\."/,
	);
	assert.match(markup, /Luna<\/span>\s*<small>\s*Released Sep 22, 2026/);
	assert.match(
		markup,
		/GPT Sol 6\.3\+<\/span>\s*<small>\s*Expected Jan \d+, 2027/,
	);
	assert.doesNotMatch(markup, /NaN|undefined/);
});
