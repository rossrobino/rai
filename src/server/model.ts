export type OutcomeKind = "range" | "no_ipo";

export interface Assumptions {
	discountRate: number;
	expectedDate: string;
	/** Current value if there is no IPO, or null when no market measures it. */
	noIpoCurrentValue: number | null;
}

export interface Outcome {
	key: string;
	label: string;
	kind: OutcomeKind;
	lower: number | null;
	upper: number | null;
	representativeValue: number | null;
	rawProbability: number;
	sourceEvent: string;
	sourceMarket: string;
	sourceQuestion: string;
	selectedMethod: string;
	bid: number | null;
	ask: number | null;
	lastTrade: number | null;
	volume: number | null;
	liquidity: number | null;
	sourceUrl: string;
	sourceUpdatedAt: string | null;
	fetchedAt: string;
	sortOrder: number;
}

export interface ThresholdObservation {
	key: string;
	label: string;
	value: number;
	/** Whether the valuation must rise or fall to reach this value. */
	direction: "up" | "down";
	/** Last calendar day the market covers. */
	deadline: string;
	provider: "polymarket";
	rawProbability: number;
	sourceEvent: string;
	sourceMarket: string;
	sourceQuestion: string;
	selectedMethod: string;
	bid: number | null;
	ask: number | null;
	lastTrade: number | null;
	volume: number | null;
	liquidity: number | null;
	participants: number | null;
	sourceUrl: string;
	sourceUpdatedAt: string | null;
	fetchedAt: string;
}

export interface ValuationInput {
	family: string;
	familyWeight: number;
	value: number;
	weight: number;
}

/**
 * Combines current-equivalent estimates without allowing a family with more
 * methods to gain weight merely because it has more inputs.
 */
export function combineValuations(inputs: ValuationInput[]) {
	if (
		inputs.some(
			(input) =>
				!Number.isFinite(input.value) ||
				input.value < 0 ||
				!Number.isFinite(input.weight) ||
				input.weight < 0 ||
				!Number.isFinite(input.familyWeight) ||
				input.familyWeight < 0,
		)
	) {
		throw new Error("Expected finite, non-negative valuation inputs.");
	}

	const groups = new Map<
		string,
		{ familyWeight: number; inputs: ValuationInput[] }
	>();
	for (const input of inputs) {
		const group = groups.get(input.family);
		if (group && group.familyWeight !== input.familyWeight) {
			throw new Error("Expected one consistent weight per evidence family.");
		}
		if (group) {
			group.inputs.push(input);
		} else {
			groups.set(input.family, {
				familyWeight: input.familyWeight,
				inputs: [input],
			});
		}
	}

	const families = [...groups.entries()].flatMap(([family, group]) => {
		const active = group.inputs.filter((input) => input.weight > 0);
		const weight = active.reduce((sum, input) => sum + input.weight, 0);
		if (group.familyWeight === 0 || weight === 0) return [];
		return [
			{
				family,
				weight: group.familyWeight,
				value:
					active.reduce((sum, input) => sum + input.value * input.weight, 0) /
					weight,
			},
		];
	});
	const weight = families.reduce((sum, family) => sum + family.weight, 0);
	if (weight === 0) {
		throw new Error(
			"Expected at least one positively weighted valuation input.",
		);
	}

	const active = inputs.filter(
		(input) => input.weight > 0 && input.familyWeight > 0,
	);
	const value =
		families.reduce((sum, family) => sum + family.value * family.weight, 0) /
		weight;
	const low = Math.min(...active.map((input) => input.value));
	const high = Math.max(...active.map((input) => input.value));

	return {
		value,
		low,
		high,
		spread: high - low,
		spreadRatio: value === 0 ? 0 : (high - low) / value,
		methods: active.length,
		families,
	};
}

/** Converts an IPO outcome ladder into a current-equivalent capitalization scenario. */
export function calculate(
	outcomes: Outcome[],
	assumptions: Assumptions,
	calculatedAt = new Date(),
) {
	if (
		!Number.isFinite(assumptions.discountRate) ||
		assumptions.discountRate < 0
	) {
		throw new Error("The discount rate must be nonnegative.");
	}

	const expected = new Date(`${assumptions.expectedDate}T12:00:00Z`);
	if (!Number.isFinite(expected.getTime()) || expected <= calculatedAt) {
		throw new Error("The expected valuation date must be in the future.");
	}

	for (const outcome of outcomes) {
		if (
			!Number.isFinite(outcome.rawProbability) ||
			outcome.rawProbability < 0 ||
			outcome.rawProbability > 1
		) {
			throw new Error(`Invalid probability for ${outcome.label}.`);
		}
		if (
			outcome.kind === "range" &&
			(outcome.representativeValue == null ||
				!Number.isFinite(outcome.representativeValue) ||
				outcome.representativeValue < 0)
		) {
			throw new Error(`Missing representative value for ${outcome.label}.`);
		}
	}

	const rawProbabilitySum = outcomes.reduce(
		(sum, outcome) => sum + outcome.rawProbability,
		0,
	);
	if (rawProbabilitySum <= 0) {
		throw new Error("Outcome probabilities must have a positive total.");
	}

	const ipoProbability = outcomes
		.filter((outcome) => outcome.kind === "range")
		.reduce(
			(sum, outcome) => sum + outcome.rawProbability / rawProbabilitySum,
			0,
		);
	const normalized = outcomes.map((outcome) => {
		const normalizedProbability = outcome.rawProbability / rawProbabilitySum;
		const conditionalProbability =
			outcome.kind === "range" && ipoProbability > 0
				? normalizedProbability / ipoProbability
				: 0;
		const contribution =
			outcome.kind === "range" && outcome.representativeValue != null
				? conditionalProbability * outcome.representativeValue
				: 0;

		return {
			...outcome,
			normalizedProbability,
			conditionalProbability,
			contribution,
		};
	});
	const conditionalIpoValue = normalized.reduce(
		(sum, outcome) => sum + outcome.contribution,
		0,
	);
	const years =
		(expected.getTime() - calculatedAt.getTime()) /
		(365.2425 * 24 * 60 * 60 * 1000);
	const factor = Math.pow(1 + assumptions.discountRate, years);
	const discountedIpoValue = conditionalIpoValue / factor;
	if (assumptions.noIpoCurrentValue == null && ipoProbability < 0.1) {
		throw new Error("An IPO is too unlikely for its odds to imply a value.");
	}
	const presentImpliedValue =
		assumptions.noIpoCurrentValue == null
			? discountedIpoValue
			: ipoProbability * discountedIpoValue +
				(1 - ipoProbability) * assumptions.noIpoCurrentValue;
	const warnings: string[] = [];

	if (rawProbabilitySum < 0.95 || rawProbabilitySum > 1.05) {
		warnings.push(
			`Raw probabilities total ${formatProbability(rawProbabilitySum)}; normalization changes the ladder materially.`,
		);
	}
	if (
		outcomes.some(
			(outcome) =>
				outcome.bid != null &&
				outcome.ask != null &&
				outcome.ask - outcome.bid > 0.1,
		)
	) {
		warnings.push(
			"At least one market has a bid–ask spread above 10 percentage points.",
		);
	}
	if (
		outcomes.some(
			(outcome) =>
				outcome.sourceUpdatedAt != null &&
				calculatedAt.getTime() - new Date(outcome.sourceUpdatedAt).getTime() >
					24 * 60 * 60 * 1000,
		)
	) {
		warnings.push(
			"At least one provider record was last updated more than 24 hours ago.",
		);
	}

	return {
		rawProbabilitySum,
		outcomes: normalized,
		ipoProbability,
		conditionalIpoValue,
		discountedIpoValue,
		noIpoCurrentValue: assumptions.noIpoCurrentValue,
		presentImpliedValue,
		years,
		warnings,
	};
}

/** Fits the closest non-increasing sequence (equal-weight isotonic fit). */
export function monotone(values: number[]) {
	const blocks: { start: number; end: number; sum: number; count: number }[] =
		[];

	for (let i = 0; i < values.length; i += 1) {
		blocks.push({
			start: i,
			end: i,
			sum: values[i] ?? 0,
			count: 1,
		});
		while (blocks.length > 1) {
			const current = blocks.at(-1);
			const previous = blocks.at(-2);
			if (
				!current ||
				!previous ||
				previous.sum / previous.count >= current.sum / current.count
			) {
				break;
			}
			blocks.splice(-2, 2, {
				start: previous.start,
				end: current.end,
				sum: previous.sum + current.sum,
				count: previous.count + current.count,
			});
		}
	}

	const adjusted = Array<number>(values.length);
	for (const block of blocks) {
		for (let i = block.start; i <= block.end; i += 1) {
			adjusted[i] = block.sum / block.count;
		}
	}
	return adjusted;
}

/** Standard normal distribution function (Abramowitz and Stegun 26.2.17). */
function normal(x: number) {
	const t = 1 / (1 + 0.2316419 * Math.abs(x));
	const tail =
		0.3989422804 *
		Math.exp((-x * x) / 2) *
		t *
		(0.31938153 +
			t *
				(-0.356563782 +
					t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
	return x > 0 ? 1 - tail : tail;
}

/** The chance that a random walk from a value touches a target by the deadline. */
export function touchChance(target: number, value: number, movement: number) {
	return 2 * normal(-Math.abs(Math.log(target / value)) / movement);
}

/** Evenly spaced values on a logarithmic scale, including both ends. */
function logSpace(from: number, to: number, count: number) {
	return Array.from(
		{ length: count },
		(_, i) => from * (to / from) ** (i / (count - 1)),
	);
}

/**
 * Estimates a current valuation from open "rises to" and "falls to" contracts.
 *
 * A target that has not been reached bounds the current value, which must lie
 * between the nearest one below and the nearest one above. Every value in that
 * range is weighted by how well it explains the quotes, using the chance that a
 * random walk touches each target. Each deadline and direction has its own
 * movement size.
 */
export function calculateThresholds(thresholds: ThresholdObservation[]) {
	if (
		thresholds.some(
			({ value, rawProbability }) =>
				!(value > 0 && rawProbability >= 0 && rawProbability <= 1),
		)
	) {
		throw new Error("Valuation targets must have valid values and quotes.");
	}
	const ordered = [...thresholds].sort(
		(a, b) => a.deadline.localeCompare(b.deadline) || a.value - b.value,
	);
	const values = (direction: "up" | "down") =>
		ordered
			.filter((threshold) => threshold.direction === direction)
			.map(({ value }) => value);
	const lower = Math.max(...values("down"));
	const upper = Math.min(...values("up"));
	// Either side being empty gives an infinite bound.
	if (!(lower > 0 && upper < Infinity && lower < upper)) {
		throw new Error(
			"Expected open valuation targets on both sides of the current value.",
		);
	}

	const movements = logSpace(0.02, 3, 48);
	// Half the bid-ask spread, so a wide quote says little about the value.
	const noise = (threshold: ThresholdObservation) =>
		Math.max(((threshold.ask ?? 1) - (threshold.bid ?? 0)) / 2, 0.05);
	const scores = (group: ThresholdObservation[], value: number) =>
		movements.map((movement) =>
			group.reduce(
				(sum, threshold) =>
					sum -
					((touchChance(threshold.value, value, movement) -
						threshold.rawProbability) /
						noise(threshold)) **
						2 /
						2,
				0,
			),
		);

	const side = (threshold: ThresholdObservation) =>
		`${threshold.deadline} ${threshold.direction}`;
	const sides = [...Map.groupBy(ordered, side)];
	const candidates = logSpace(lower, upper, 61).map((value) => ({
		value,
		scores: new Map(sides.map(([key, group]) => [key, scores(group, value)])),
	}));
	const best = new Map(
		sides.map(([key]) => [
			key,
			Math.max(...candidates.flatMap(({ scores }) => scores.get(key) ?? [])),
		]),
	);
	const weighted = candidates.map(({ value, scores }) => {
		const fits = new Map(
			[...scores].map(([key, values]) => {
				const weights = values.map((score) =>
					Math.exp(score - (best.get(key) ?? 0)),
				);
				return [
					key,
					{ weights, total: weights.reduce((sum, weight) => sum + weight, 0) },
				];
			}),
		);
		return {
			value,
			fits,
			weight: [...fits.values()].reduce((sum, { total }) => sum * total, 1),
		};
	});
	const total = weighted.reduce((sum, { weight }) => sum + weight, 0);
	if (!(total > 0)) {
		throw new Error("No current value is consistent with the quotes.");
	}

	const quantile = (share: number) => {
		let sum = 0;
		for (const { value, weight } of weighted) {
			sum += weight / total;
			if (sum >= share) return value;
		}
		return upper;
	};

	return {
		value:
			weighted.reduce((sum, { value, weight }) => sum + value * weight, 0) /
			total,
		low: quantile(0.1),
		high: quantile(0.9),
		lower,
		upper,
		thresholds: ordered.map((threshold) => ({
			...threshold,
			fittedProbability:
				weighted.reduce((sum, candidate) => {
					const fit = candidate.fits.get(side(threshold));
					if (!fit || candidate.weight === 0) return sum;
					const mean =
						fit.weights.reduce(
							(sum, weight, i) =>
								sum +
								weight *
									touchChance(
										threshold.value,
										candidate.value,
										movements[i] ?? 1,
									),
							0,
						) / fit.total;
					return sum + mean * candidate.weight;
				}, 0) / total,
		})),
	};
}

/** Formats values stored as millions of US dollars. */
export function formatMoney(value: number, headline = false) {
	if (!Number.isFinite(value)) return "—";
	if (headline) {
		if (Math.abs(value) >= 1_000_000) {
			return `$${(value / 1_000_000).toFixed(2)}T`;
		}
		if (Math.abs(value) >= 1_000) {
			return `$${(value / 1_000).toFixed(2)}B`;
		}
		return `$${value.toFixed(2)}M`;
	}
	if (Math.abs(value) >= 1_000_000) {
		return `$${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}T`;
	}
	if (Math.abs(value) >= 1_000) {
		return `$${(value / 1_000).toFixed(1).replace(/\.0$/, "")}B`;
	}
	return `$${Math.round(value)}M`;
}

export function formatProbability(value: number) {
	return `${(value * 100).toFixed(1)}%`;
}

/** Formats a signed decimal change as a percentage with two decimal places. */
export function formatPercentChange(value: number) {
	if (!Number.isFinite(value)) return "—";
	const normalized = Math.abs(value) < 0.00005 ? 0 : value;
	return `${normalized > 0 ? "+" : ""}${(normalized * 100).toFixed(2)}%`;
}

export function formatDate(value: string) {
	return new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(value));
}

export function formatDateTime(value: string) {
	return new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
		hour: "numeric",
		minute: "2-digit",
		timeZone: "America/New_York",
		timeZoneName: "short",
	}).format(new Date(value));
}
