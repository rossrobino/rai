import type { JSX } from "ovr";
import {
	calculate,
	calculateThresholds,
	formatMoney,
	formatProbability,
	touchChance,
	type Outcome,
	type ThresholdObservation,
} from "@/server/model";
import { estimateRelease } from "@/server/releases";

/**
 * Drawings for the methodology page. Their odds are made up, but every estimate
 * in them comes from the same functions as the rest of the site.
 *
 * Horizontal positions are percentages and vertical ones are pixels, so a
 * drawing fits any screen while its text keeps its size.
 */

const height = 200;
/** Where 0% and 100% sit. */
const bottom = 164;
const top = 28;

const y = (chance: number) => bottom - chance * (bottom - top);

/** Maps a value onto the width, leaving room for labels at both ends. */
const scale = (from: number, to: number) => (value: number) =>
	6 + (88 * (value - from)) / (to - from);

const path = (points: [number, number][]) =>
	points
		.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`)
		.join("");

const percent = (chance: number) => formatProbability(chance).replace(".0", "");

/** Whole billions: example odds do not call for more. */
const money = (value: number) => formatMoney(Math.round(value / 1_000) * 1_000);

function Figure(props: {
	label: string;
	caption: string;
	/** Lines and areas, in percent across and pixels down. */
	shapes: JSX.Element;
	/** Points and text. */
	children: JSX.Element;
}) {
	return (
		<figure>
			<svg
				class="drawing"
				role="img"
				aria-label={props.label}
				width="100%"
				height={height}
			>
				<svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
					<path class="axis" d={`M0 ${bottom}H100`} />
					{props.shapes}
				</svg>
				{props.children}
			</svg>
			<figcaption>{props.caption}</figcaption>
		</figure>
	);
}

/** A market's odds, labeled on the side that the line does not cross. */
function Dot(props: { x: number; chance: number; side: "start" | "end" }) {
	const { x, chance, side } = props;
	return (
		<>
			<circle cx={`${x}%`} cy={y(chance)} r="4" />
			<text
				class={side}
				x={`${x}%`}
				y={y(chance) - 7}
				dx={side === "end" ? -6 : 6}
			>
				{percent(chance)}
			</text>
		</>
	);
}

function Tick(props: { x: number; children: JSX.Element }) {
	return (
		<text class="quiet" x={`${props.x}%`} y={bottom + 22}>
			{props.children}
		</text>
	);
}

const quote = {
	sourceEvent: "",
	sourceMarket: "",
	sourceQuestion: "",
	selectedMethod: "",
	lastTrade: null,
	volume: null,
	liquidity: null,
	sourceUrl: "",
	sourceUpdatedAt: null,
	fetchedAt: "",
};

const targets = (
	[
		["down", 60_000, 0.11],
		["down", 80_000, 0.44],
		["up", 125_000, 0.6],
		["up", 160_000, 0.25],
	] as const
).map(([direction, value, rawProbability]): ThresholdObservation => ({
	...quote,
	key: String(value),
	label: formatMoney(value),
	value,
	direction,
	deadline: "2027-12-31",
	provider: "polymarket",
	rawProbability,
	bid: rawProbability - 0.02,
	ask: rawProbability + 0.02,
	participants: null,
}));

/** The movement size that brings one side of the curve closest to its odds. */
function closestMovement(value: number, side: ThresholdObservation[]) {
	const error = (movement: number) =>
		side.reduce(
			(sum, target) =>
				sum +
				(touchChance(target.value, value, movement) - target.rawProbability) **
					2,
			0,
		);
	return Array.from({ length: 300 }, (_, i) => 0.02 + i * 0.005).reduce(
		(best, movement) => (error(movement) < error(best) ? movement : best),
	);
}

/** The value whose chances of rising and falling fit the odds. */
export function TargetsFigure() {
	const { value } = calculateThresholds(targets);
	const from = 50_000;
	const to = 195_000;
	const across = scale(Math.log(from), Math.log(to));
	const x = (amount: number) => across(Math.log(amount));
	const movement = {
		down: closestMovement(
			value,
			targets.filter(({ direction }) => direction === "down"),
		),
		up: closestMovement(
			value,
			targets.filter(({ direction }) => direction === "up"),
		),
	};
	const steps = 60;
	const curve = [
		...Array.from(
			{ length: steps },
			(_, i) => from * (value / from) ** (i / steps),
		),
		...Array.from(
			{ length: steps + 1 },
			(_, i) => value * (to / value) ** (i / steps),
		),
	].map((amount): [number, number] => [
		x(amount),
		y(touchChance(amount, value, amount < value ? movement.down : movement.up)),
	]);

	return (
		<Figure
			label={`Example of a company with four markets. The odds of its valuation falling to $60B or $80B, or rising to $125B or $160B, fit a curve that peaks at ${money(value)}.`}
			caption="Each dot is the chance of reaching that value. A company has already reached the value it has today, so the curve peaks there at 100%. Rai finds the peak that fits the dots."
			shapes={
				<>
					<path class="guide" d={`M${x(value)} ${top}V${bottom}`} />
					<path class="line" d={path(curve)} />
				</>
			}
		>
			<text class="result" x={`${x(value)}%`} y={top - 12}>
				Today {money(value)}
			</text>
			{targets.map((target) => (
				<>
					<Dot
						x={x(target.value)}
						chance={target.rawProbability}
						side={target.direction === "down" ? "end" : "start"}
					/>
					<Tick x={x(target.value)}>{target.label}</Tick>
				</>
			))}
		</Figure>
	);
}

const brackets: Outcome[] = (
	[
		[50_000, 0.15],
		[100_000, 0.4],
		[150_000, 0.3],
		[200_000, 0.15],
	] as const
).map(([lower, rawProbability], i) => ({
	...quote,
	key: String(lower),
	label: `${formatMoney(lower)}–${formatMoney(lower + 50_000)}`,
	kind: "range",
	lower,
	upper: lower + 50_000,
	representativeValue: lower + 25_000,
	rawProbability,
	bid: null,
	ask: null,
	sortOrder: i,
}));

/** First-day values weighed by their odds, then discounted. */
export function FirstDayFigure() {
	const { conditionalIpoValue: average, discountedIpoValue: today } = calculate(
		brackets,
		{
			discountRate: 0.1,
			expectedDate: "2028-12-31",
			noIpoCurrentValue: null,
		},
		new Date("2026-12-31T12:00:00Z"),
	);
	const x = scale(50_000, 250_000);
	// The bars share the height below the two results.
	const tallest = Math.max(
		...brackets.map(({ rawProbability }) => rawProbability),
	);
	const barTop = (chance: number) => bottom - (chance / tallest) * 76;
	const line = 44;

	return (
		<Figure
			label={`Example of a company with four possible first-day values between $50B and $250B. Weighed by their odds they average ${money(average)}, which is worth ${money(today)} today.`}
			caption="Each bar is the chance of a first-day value in that range. Rai takes their average, then discounts it for the wait, here two years."
			shapes={
				<>
					{brackets.map(({ lower, upper, rawProbability }) => {
						const left = x(lower ?? 0) + 0.3;
						const right = x(upper ?? 0) - 0.3;
						return (
							<path
								class="bar"
								d={`M${left} ${bottom}V${barTop(rawProbability)}H${right}V${bottom}Z`}
							/>
						);
					})}
					<path class="guide" d={`M${x(average)} ${line}V${bottom}`} />
					<path class="line" d={`M${x(today)} ${line}H${x(average)}`} />
					<path class="line" d={`M${x(today)} ${line}V${bottom}`} />
				</>
			}
		>
			<circle class="open" cx={`${x(average)}%`} cy={line} r="4" />
			<circle cx={`${x(today)}%`} cy={line} r="4" />
			<text class="result end" x={`${x(today)}%`} y={line - 16}>
				Today {money(today)}
			</text>
			<text class="quiet start" x={`${x(average)}%`} y={line - 16}>
				First day {money(average)}
			</text>
			{brackets.map(({ lower, rawProbability }) => (
				<text class="quiet start" x={`${x(lower ?? 0)}%`} y={bottom - 8} dx={2}>
					{percent(rawProbability)}
				</text>
			))}
			{[50_000, 100_000, 150_000, 200_000, 250_000].map((amount) => (
				<Tick x={x(amount)}>{formatMoney(amount)}</Tick>
			))}
		</Figure>
	);
}

const start = "2027-01-01";

/** A short date without its year, for labels in a drawing. */
function shortDate(date: string) {
	return new Date(date).toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		timeZone: "UTC",
	});
}

/** The date on which the odds of a release reach 50%. */
export function ReleaseFigure() {
	const release = estimateRelease(
		{
			name: "",
			lab: "",
			url: "",
			contracts: (
				[
					["2027-01-31", 0.3],
					["2027-02-28", 0.7],
					["2027-03-31", 0.85],
				] as const
			).map(([deadline, rawProbability]) => ({
				deadline,
				rawProbability,
				bid: null,
				ask: null,
				volume: null,
			})),
		},
		new Date(`${start}T00:00:00Z`),
	);
	if (!release?.early || !release.median || !release.late) return null;

	const { contracts, early, median, late } = release;
	const time = (date: string) => new Date(date).getTime();
	const across = scale(time(start), time(release.lastDeadline));
	const x = (date: string) => across(time(date));
	const window = `${shortDate(early)} – ${shortDate(late)}`;

	return (
		<Figure
			label={`Example of a model with a 30% chance of release by January 31, 70% by February 28, and 85% by March 31. The chance reaches 50% on ${shortDate(median)}, and the likely window is ${window}.`}
			caption={`Each dot is the chance that a model is out by that deadline. The date is where the line crosses 50%. The shaded window, ${window}, runs from 25% to 75%.`}
			shapes={
				<>
					<path
						class="window"
						d={`M${x(early)} ${bottom}V${top}H${x(late)}V${bottom}Z`}
					/>
					<path class="guide" d={`M0 ${y(0.5)}H${x(median)}V${bottom}`} />
					<path
						class="line"
						d={path([
							[x(start), y(0)],
							...contracts.map(
								({ deadline, probability }): [number, number] => [
									x(deadline),
									y(probability),
								],
							),
						])}
					/>
				</>
			}
		>
			<text class="quiet start" x="0" y={y(0.5) - 8}>
				50%
			</text>
			<circle class="open" cx={`${x(median)}%`} cy={y(0.5)} r="4" />
			<text class="result start" x={`${x(median) + 2.5}%`} y={y(0.5) + 16}>
				{shortDate(median)}
			</text>
			<Tick x={x(start)}>Today</Tick>
			{contracts.map(({ deadline, probability }) => (
				<>
					<Dot x={x(deadline)} chance={probability} side="end" />
					<Tick x={x(deadline)}>{shortDate(deadline)}</Tick>
				</>
			))}
		</Figure>
	);
}
