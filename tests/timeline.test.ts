import assert from "node:assert/strict";
import { test } from "bun:test";
import { Render } from "ovr";
import { jsx } from "ovr/jsx-runtime";
import { parsePastRelease } from "../src/server/polymarket";
import {
	estimateRelease,
	mergeReleases,
	releaseNotes,
	type Release,
} from "../src/server/releases";
import {
	assignLanes,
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

test("the timeline places releases on a shared axis around today", () => {
	assert.equal(timelineStart(now).toISOString(), "2026-07-01T00:00:00.000Z");
	const { rows, months, today } = timelineRows(
		[
			{ name: "Old", lab: "openai", date: "2026-06-30" },
			{ name: "A", lab: "openai", date: "2026-09-22" },
			{ name: "B", lab: "openai", date: "2026-09-22" },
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
		"Jul Aug Sep Oct Nov Dec Jan Feb Mar Apr May Jun",
	);
	// Meta has no dot, because its only model has no expected date.
	assert.deepEqual(
		rows.map(({ lab }) => lab),
		["OpenAI"],
	);
	const [a, b, next] = rows[0]?.dots ?? [];
	assert.equal(a?.x, b?.x);
	assert.notEqual(a?.lane, b?.lane);
	assert.ok(a && next?.window && a.x < today && next.x > today);
	assert.ok(next.window[0] < next.x && next.window[1] > next.x);
});

test("dots that would overlap use separate lanes", () => {
	assert.deepEqual(assignLanes([10, 10, 11, 20, 50]), [0, 1, 2, 0, 0]);
});

test("each lab's row is described in words", async () => {
	const markup = await new Render({
		markup: jsx(Timeline, {
			now,
			past: [
				{ name: "Sol", lab: "openai", date: "2026-09-22" },
				{ name: "Luna", lab: "openai", date: "2026-09-22" },
			],
			upcoming: [upcoming("openai", [["2027-01-31", 0.6]])],
		}),
	}).string();
	assert.match(
		markup,
		/aria-label="OpenAI last released Sol and Luna on Sep 22, 2026\. Next may be Model 2\+, around Jan \d+, 2027\."/,
	);
	assert.match(markup, /Luna\s*<small>\s*Released Sep 22, 2026/);
	assert.match(markup, /Model 2\+\s*<small>\s*Expected Jan \d+, 2027/);
	assert.doesNotMatch(markup, /NaN|undefined/);
});
