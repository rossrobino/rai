import { adapter } from "@domcojs/vercel";
import { katex } from "@mdit/plugin-katex";
import { md } from "@robino/md";
import { domco } from "domco";
import { cp, readFile, writeFile } from "node:fs/promises";
import { defineConfig, loadEnv } from "vite";
import { MethodSchema } from "./src/server/method-schema.ts";

const deployment = await adapter({
	config: { maxDuration: 60 },
	isr: {
		// once a day: most visits are from search bots, and each refresh costs CPU
		expiration: 86400,
		allowQuery: ["method", "view"],
	},
});
const run = deployment.run;
deployment.run = async () => {
	await run?.();
	const file = new URL(".vercel/output/config.json", import.meta.url);
	const output = JSON.parse(await readFile(file, "utf8"));
	// The snapshot job and status check get a copy of the function without ISR.
	// They run once a day, so a response cached for a day could stand in for a run.
	const functions = new URL(".vercel/output/functions/", import.meta.url);
	await cp(new URL("fn.func", functions), new URL("cron.func", functions), {
		recursive: true,
	});
	output.routes.unshift(
		{
			src: "^/api/cron/(.*)$",
			dest: "/cron?__pathname=api/cron/$1",
		},
		{ src: "^/api/status$", dest: "/cron?__pathname=api/status" },
	);
	output.crons = [
		{ path: "/api/cron/snapshot-valuations", schedule: "0 12 * * *" },
	];
	await writeFile(file, `${JSON.stringify(output, null, "\t")}\n`);
};

export default defineConfig(({ mode }) => {
	Object.assign(process.env, loadEnv(mode, ".", ""));

	return {
		plugins: [
			md({
				FrontmatterSchema: MethodSchema,
				plugins: [katex],
			}),
			domco({
				adapter: deployment,
			}),
		],
	};
});
