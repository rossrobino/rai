import {
	formatGpuPrice,
	formatMonth,
	monthEnd,
	type GpuForecast,
	type GpuPrice,
} from "@/server/gpu-prices";

/**
 * Horizontal positions are percentages and vertical ones are pixels, so a chart
 * fits any screen while its text keeps its size.
 */
const height = 224;
const top = 30;
const bottom = height - 24;

const monthStart = (month: string) => Date.parse(`${month}-01T00:00:00Z`);

/** The smallest round step that needs at most four lines. */
function tickStep(highest: number) {
	return (
		[0.25, 0.5, 1, 2, 3, 4, 5, 10, 20, 25, 50].find(
			(step) => highest / step <= 4,
		) ?? 100
	);
}

/** Places a chip's prices. The months are shared by every chart on the page. */
export function priceChart(
	forecast: GpuForecast,
	all: GpuForecast[],
	earlier: GpuPrice[] = [],
) {
	const months = all.flatMap(({ prices }) => prices.map(({ month }) => month));
	const from = Math.min(...months.map(monthStart));
	const to = Math.max(...months.map(monthEnd));
	const x = (time: number) => 8 + (88 * (time - from)) / (to - from);

	const highest = Math.max(
		...forecast.prices.map(({ median, high }) => high ?? median),
		...earlier.map(({ median }) => median),
	);
	const y = (price: number) =>
		bottom - (Math.min(price, highest) / highest) * (bottom - top);

	const middle = (month: string) =>
		x((monthStart(month) + monthEnd(month)) / 2);
	const points = forecast.prices.map((price) => {
		const before = earlier.find(({ month }) => month === price.month)?.median;
		return {
			...price,
			x: middle(price.month),
			y: y(price.median),
			yLow: y(price.low ?? 0),
			yHigh: y(price.high ?? highest),
			/** What was expected before, and where to draw it. */
			before,
			yBefore: before == null ? null : y(before),
		};
	});

	const step = tickStep(highest);
	const ticks = Array.from(
		{ length: Math.floor(highest / step) + 1 },
		(_, i) => ({ y: y(i * step), label: `$${+(i * step).toFixed(2)}` }),
	);

	const seasons: { x: number; label: string }[] = [];
	const start = new Date(from);
	for (let i = 0; ; i += 1) {
		const time = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i);
		if (time >= to) break;
		const month = new Date(time).getUTCMonth();
		if (month % 6 === 0) {
			const label = month === 0 ? new Date(time).getUTCFullYear() : "Jul";
			seasons.push({ x: x(time), label: String(label) });
		}
	}
	return { points, ticks, seasons };
}

type Point = ReturnType<typeof priceChart>["points"][number];

const path = (points: [number, number][]) =>
	points
		.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(1)}`)
		.join("");

export function formatRange({ low, high }: Pick<Point, "low" | "high">) {
	if (low == null) return high == null ? "" : `under ${formatGpuPrice(high)}`;
	if (high == null) return `over ${formatGpuPrice(low)}`;
	return `${formatGpuPrice(low)}–${high.toFixed(2)}`;
}

/** Names the closest month while the chart is pointed at or tapped. */
function Target({ points, i }: { points: Point[]; i: number }) {
	const point = points[i]!;
	const before = points[i - 1];
	const after = points[i + 1];
	const start = before ? (before.x + point.x) / 2 : 0;
	const end = after ? (after.x + point.x) / 2 : 100;
	const side = point.x < 25 ? " early" : point.x > 75 ? " late" : "";
	return (
		<span
			class={`target${side}`}
			style={`--x:${((100 * (point.x - start)) / (end - start)).toFixed(2)}%;--y:${(height - point.y).toFixed(1)}px;inline-size:${(end - start).toFixed(2)}%;inset-inline-start:${start.toFixed(2)}%`}
			tabindex="-1"
		>
			<span class="tip">
				{formatGpuPrice(point.median)}
				<small>{formatMonth(point.month)}</small>
				<small>
					{point.past ? "Past average" : `Likely ${formatRange(point)}`}
				</small>
				{point.before == null ? null : (
					<small>{formatGpuPrice(point.before)} a month ago</small>
				)}
			</span>
		</span>
	);
}

/** A chip's expected price by month, inside its likely range. */
export function PriceChart(props: {
	forecast: GpuForecast;
	all: GpuForecast[];
	/** What the markets expected a month ago. */
	earlier: GpuPrice[];
}) {
	const { forecast } = props;
	const { points, ticks, seasons } = priceChart(
		forecast,
		props.all,
		props.earlier,
	);
	const first = points[0];
	const last = points.at(-1);
	if (!first || !last) return null;
	// The last price goes below its point when the earlier line is just above.
	const crowded =
		last.yBefore != null && last.yBefore < last.y && last.y - last.yBefore < 30;

	const label = `${forecast.chip} average rental price: ${points
		.map(
			({ month, median }) =>
				`${formatGpuPrice(median)} in ${formatMonth(month)}`,
		)
		.join(", ")}.`;
	return (
		<div class="price-chart">
			<svg
				class="drawing"
				role="img"
				aria-label={label}
				width="100%"
				height={height}
			>
				<svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
					{ticks.map(({ y }) => (
						<path class="axis" d={`M0 ${y.toFixed(1)}H100`} />
					))}
					<path
						class="window"
						d={`${path([
							...points.map(({ x, yHigh }): [number, number] => [x, yHigh]),
							...points
								.toReversed()
								.map(({ x, yLow }): [number, number] => [x, yLow]),
						])}Z`}
					/>
					<path
						class="guide"
						d={path(
							points.flatMap(({ x, yBefore }): [number, number][] =>
								yBefore == null ? [] : [[x, yBefore]],
							),
						)}
					/>
					<path
						class="line"
						d={path(points.map(({ x, y }): [number, number] => [x, y]))}
					/>
				</svg>
				{ticks.map(({ y, label }) => (
					<text class="quiet start" x="0" y={(y - 5).toFixed(1)}>
						{label}
					</text>
				))}
				{seasons.map(({ x, label }) => (
					<text class="quiet" x={`${x.toFixed(2)}%`} y={height - 6}>
						{label}
					</text>
				))}
				{points.map(({ x, y, past }) => (
					<circle
						class={past ? undefined : "open"}
						cx={`${x.toFixed(2)}%`}
						cy={y.toFixed(1)}
						r="4"
					/>
				))}
				<text
					class="result"
					x={`${last.x.toFixed(2)}%`}
					y={(last.y + (crowded ? 20 : -11)).toFixed(1)}
				>
					{formatGpuPrice(last.median)}
				</text>
			</svg>
			<div aria-hidden="true">
				{points.map((_, i) => (
					<Target points={points} i={i} />
				))}
			</div>
		</div>
	);
}
