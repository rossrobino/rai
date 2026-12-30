import type { PastRelease } from "@/server/releases";

/**
 * Release notes that most of the dates below come from. The rest are from
 * Wikipedia and news reports, including all of Meta, Moonshot AI, and Microsoft.
 */
export const historySources = [
	{
		name: "Anthropic",
		url: "https://platform.claude.com/docs/en/release-notes/overview",
	},
	{ name: "OpenAI", url: "https://developers.openai.com/api/docs/changelog" },
	{ name: "Google", url: "https://ai.google.dev/gemini-api/docs/changelog" },
	{ name: "SpaceXAI", url: "https://docs.x.ai/developers/release-notes" },
	{ name: "DeepSeek", url: "https://api-docs.deepseek.com/updates" },
	{
		name: "Alibaba",
		url: "https://www.alibabacloud.com/help/en/model-studio/newly-released-models",
	},
	{ name: "Z.ai", url: "https://docs.z.ai/release-notes/new-released" },
	{ name: "Mistral", url: "https://docs.mistral.ai/resources/release-notes" },
	{
		name: "Amazon",
		url: "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html",
	},
];

/**
 * Releases in 2026 of the models Rai follows, by lab. A date is when a model
 * opened to customers in general, which can be a public preview or the API. Later releases are added
 * from Polymarket on their own, so this list does not have to be kept up.
 */
const history: Record<string, Array<[date: string, ...names: string[]]>> = {
	anthropic: [
		["2026-02-05", "Claude Opus 4.6"],
		["2026-02-17", "Claude Sonnet 4.6"],
		["2026-04-16", "Claude Opus 4.7"],
		["2026-05-28", "Claude Opus 4.8"],
		["2026-06-09", "Claude Fable 5", "Claude Mythos 5"],
		["2026-06-30", "Claude Sonnet 5"],
		["2026-07-24", "Claude Opus 5"],
		["2026-09-01", "Claude Fable 5.1", "Claude Mythos 5.1"],
		["2026-09-22", "Claude Opus 5.5"],
		["2026-09-28", "Claude Sonnet 5.5"],
		["2026-10-07", "Claude Haiku 5.5"],
		["2026-11-09", "Claude Fable 5.2", "Claude Mythos 5.2"],
		["2026-12-21", "Claude Opus 5.6", "Claude Sonnet 5.6"],
	],
	openai: [
		["2026-02-05", "GPT-5.3-Codex"],
		["2026-03-03", "GPT-5.3 Instant"],
		["2026-03-05", "GPT-5.4"],
		["2026-04-21", "GPT Image 2"],
		["2026-04-23", "GPT-5.5"],
		["2026-07-09", "GPT-5.6 Sol", "GPT-5.6 Terra", "GPT-5.6 Luna"],
		["2026-09-03", "GPT-6 Astra"],
		["2026-09-08", "GPT Image 2.5"],
		["2026-09-22", "GPT-6 Sol", "GPT-6 Luna"],
		["2026-09-29", "GPT-6.1 Sol"],
		["2026-10-26", "GPT-6.1 Terra"],
		["2026-11-04", "GPT Image 2.6"],
		["2026-11-17", "GPT-6.2 Astra", "GPT-6.2 Sol"],
		["2026-12-11", "GPT-6.3 Astra"],
	],
	google: [
		["2026-02-19", "Gemini 3.1 Pro"],
		["2026-03-03", "Gemini 3.1 Flash-Lite"],
		["2026-03-25", "Lyria 3"],
		["2026-05-19", "Gemini 3.5 Flash"],
		["2026-07-21", "Gemini 3.6 Flash", "Gemini 3.5 Flash-Lite"],
		["2026-08-13", "Gemini 3.7 Flash"],
		["2026-09-02", "Gemini 3.8 Flash"],
		["2026-09-03", "Lyria 3.5"],
		["2026-10-13", "Gemini 4 Argon"],
		["2026-11-10", "Gemini 4 Carbon"],
		["2026-11-11", "Gemini Decision 1"],
		["2026-11-12", "Gemini 4 Hydrogen"],
		["2026-11-18", "Gemini 4 Neon"],
		["2026-12-15", "Gemini Decision 2", "Lyria 4"],
		["2026-12-18", "Gemini Helium"],
	],
	spacexai: [
		["2026-03-10", "Grok 4.20"],
		["2026-04-30", "Grok 4.3"],
		["2026-07-08", "Grok 4.5"],
		["2026-08-12", "Grok 4.6"],
		["2026-09-21", "Grok 4.7"],
	],
	meta: [
		["2026-04-08", "Muse Spark"],
		["2026-07-09", "Muse Spark 1.1"],
		["2026-08-05", "Muse Spark 1.2"],
		["2026-09-02", "Muse Spark 1.3"],
		["2026-10-12", "Muse Wonder"],
	],
	deepseek: [
		["2026-04-24", "DeepSeek-V4-Pro Preview", "DeepSeek-V4-Flash Preview"],
		["2026-07-31", "DeepSeek-V4-Flash"],
		["2026-08-13", "DeepSeek-V4-Pro"],
		["2026-09-10", "DeepSeek-V4.1-Flash"],
		["2026-10-17", "DeepSeek-V4.1-Flash-1017"],
		["2026-12-14", "DeepSeek-V4.1-Flash-1214"],
	],
	alibaba: [
		["2026-02-15", "Qwen3.5-Plus"],
		["2026-02-23", "Qwen3.5-Flash"],
		["2026-04-01", "Qwen3.6-Plus"],
		["2026-04-16", "Qwen3.6-Flash"],
		["2026-04-20", "Qwen3.6-Max Preview"],
		["2026-05-20", "Qwen3.7-Max"],
		["2026-06-01", "Qwen3.7-Plus"],
		["2026-07-21", "Qwen3.7-Flash"],
		["2026-08-02", "Qwen3.8-Max"],
		["2026-08-26", "Qwen3.8-Flash"],
		["2026-11-11", "Qwen4-Max Preview"],
		["2026-11-16", "Qwen4-Max"],
	],
	moonshot: [
		["2026-01-27", "Kimi K2.5"],
		["2026-04-20", "Kimi K2.6"],
		["2026-06-12", "Kimi K2.7 Code"],
		["2026-07-16", "Kimi K3"],
	],
	zai: [
		["2026-02-12", "GLM-5"],
		["2026-04-07", "GLM-5.1"],
		["2026-06-16", "GLM-5.2"],
		["2026-08-18", "GLM-5.3"],
		["2026-08-26", "GLM-5.3-Flash"],
		["2026-11-23", "GLM-5.4"],
	],
	mistral: [
		["2026-03-16", "Mistral Small 4"],
		["2026-04-28", "Mistral Medium 3.5"],
		["2026-10-06", "Mistral Large 4"],
	],
	microsoft: [["2026-06-02", "MAI-Thinking-1"]],
	amazon: [["2026-12-01", "Ergo-1.0"]],
};

export const releaseHistory: PastRelease[] = Object.entries(history).flatMap(
	([lab, days]) =>
		days.flatMap(([date, ...names]) =>
			names.map((name) => ({ name, lab, date })),
		),
);
