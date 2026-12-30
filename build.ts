import { build, vercel } from "crumpet";

// `bun --watch build.ts` runs the dev server, `bun build.ts` builds
const development = process.execArgv.includes("--watch");

await build({
	development,
	server: "src/server/+app.tsx",
	client: {
		entrypoints: [
			"src/client/+style.css",
			"src/client/math.css",
			"src/client/analytics/+script.ts",
			"src/client/history/+script.ts",
		],
	},
});

// after a build, not in development: `.vercel/output/`, which Vercel deploys
await vercel({ config: { maxDuration: 60 } });

if (!development) {
	const file = Bun.file(".vercel/output/config.json");
	const config = await file.json();
	config.crons = [
		{ path: "/api/cron/snapshot-valuations", schedule: "0 12 * * *" },
	];
	await Bun.write(file, `${JSON.stringify(config, null, "\t")}\n`);
}
