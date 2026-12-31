import assert from "node:assert/strict";
import { test } from "bun:test";
import { getMethodProviders, providers } from "../src/server/providers";

test("public prediction-market APIs are configured as active providers", () => {
	assert.deepEqual(
		providers
			.filter((provider) => provider.status === "active")
			.map((provider) => provider.id),
		["polymarket"],
	);
	assert.equal(providers.length, 1);
});

test("every method has an active provider", () => {
	for (const method of [
		"prediction-market-ipo",
		"prediction-market-valuation-thresholds",
		"prediction-market-release-dates",
		"prediction-market-gpu-prices",
	]) {
		assert.deepEqual(
			getMethodProviders(method).map(({ id, status }) => [id, status]),
			[["polymarket", "active"]],
		);
	}
});
