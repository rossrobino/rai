import assert from "node:assert/strict";
import { test } from "bun:test";
import { Render } from "ovr";
import { jsx } from "ovr/jsx-runtime";
import {
	FirstDayFigure,
	ReleaseFigure,
	TargetsFigure,
} from "../src/server/figures";

const draw = (figure: typeof ReleaseFigure) =>
	new Render({ markup: jsx(figure, {}) }).string();

test("the methodology drawings show the results of the real calculations", async () => {
	assert.match(await draw(TargetsFigure), />Today \$101B</);

	const first = await draw(FirstDayFigure);
	assert.match(first, />First day \$148B</);
	assert.match(first, />Today \$122B</);

	const release = await draw(ReleaseFigure);
	assert.match(release, />Feb 14</);
	assert.match(release, /Jan 26 – Mar 11/);
});

test("every drawing is described in words and stays on the page", async () => {
	for (const figure of [TargetsFigure, FirstDayFigure, ReleaseFigure]) {
		const markup = await draw(figure);
		assert.match(markup, /role="img" aria-label="Example of a /);
		assert.doesNotMatch(markup, /NaN|undefined|Infinity/);
		const positions = [...markup.matchAll(/ c?x="([\d.-]+)%"/g)];
		assert.ok(positions.length > 5);
		for (const [, x] of positions) {
			assert.ok(Number(x) >= 0 && Number(x) <= 100, x);
		}
	}
});
