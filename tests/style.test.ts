import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
	readFile(new URL(`../src/${path}`, import.meta.url), "utf8");
const [css, uico, routes, ui] = await Promise.all(
	[
		"client/+style.css",
		"client/uico.css",
		"server/routes.tsx",
		"server/ui.tsx",
	].map(read),
);

test("the site is styled by its own copy of uico", async () => {
	const pkg = await readFile(
		new URL("../package.json", import.meta.url),
		"utf8",
	);

	assert.match(css, /@import "\.\/uico\.css";/);
	assert.match(uico, /color-scheme: light dark;/);
	assert.doesNotMatch(pkg, /"uico"/);
});

test("the theme is black, white, and neutral gray", () => {
	const colors = `${css}\n${uico}`
		.split("\n")
		// uico's red for destructive buttons, which Rai does not use
		.filter((line) => !line.includes("--destructive"))
		.join("\n")
		.matchAll(/oklch\([\d.]+ ([\d.]+) [\d.]+\)/g);

	for (const [color, chroma] of colors) {
		assert.equal(Number(chroma), 0, color);
	}
	assert.match(uico, /--chroma-start: 0;\s*--chroma-end: 0;/);
	assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\brgba?\(|\bhsla?\(/i);
	assert.doesNotMatch(routes, /class="[^"]*\b(?:positive|negative)\b/);
});

test("muted text meets WCAG AA contrast in both schemes", () => {
	const match = uico?.match(
		/--muted-foreground: light-dark\(oklch\(([\d.]+) 0 0\), oklch\(([\d.]+) 0 0\)\)/,
	);
	assert.ok(match);

	// The luminance of a neutral oklch color is its lightness cubed.
	const light = 1.05 / (Number(match[1]) ** 3 + 0.05);
	const dark = (Number(match[2]) ** 3 + 0.05) / 0.05;
	assert.ok(light >= 4.5, `light ${light.toFixed(2)}`);
	assert.ok(dark >= 4.5, `dark ${dark.toFixed(2)}`);
});

test("numeric text uses tabular figures throughout the document", () => {
	assert.match(
		css ?? "",
		/@layer utilities\s*\{\s*:where\(\*\)\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/s,
	);
});

test("every page gets shared Open Graph and Twitter card metadata", () => {
	for (const pattern of [
		/import og from "@\/assets\/rai-og\.png\?no-inline";/,
		/new URL\(og, "https:\/\/rai\.robino\.dev"\)\.href/,
		/property="og:title" content=\{title\}/,
		/property="og:description" content=\{description\}/,
		/property="og:image" content=\{image\}/,
		/property="og:image:width" content="1200"/,
		/property="og:image:height" content="630"/,
		/name="twitter:card" content="summary_large_image"/,
		/name="twitter:image" content=\{image\}/,
	]) {
		assert.match(ui ?? "", pattern);
	}
});

test("the old dashboard address leads to the company list", () => {
	assert.match(
		routes ?? "",
		/"\/dashboard"\)\.use\(\(c\) =>\s*c\.redirect\("\/valuations", 301\)/,
	);
});

test("weak data is marked where it is shown", () => {
	assert.match(routes ?? "", /wide\(quote\) \? "\*" : ""/);
	assert.match(routes ?? "", /quotes\.some\(wide\)\s*\? "\* Spread over 10/);
	assert.match(routes ?? "", /poor\(threshold\) \? "†" : ""/);
	assert.match(routes ?? "", /quotes\.filter\(stale\)/);
	assert.match(routes ?? "", /"IPO odds only"/);
});
