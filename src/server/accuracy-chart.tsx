import type { ScoredRelease, scoreOdds } from "@/server/accuracy";
import { formatDate } from "@/server/model";

/** Days shown either side of the release. Bigger misses sit at the edge. */
const earliest = -30;
const latest = 60;
const step = 11;

const position = (error: number) =>
	4 +
	(78 * (Math.min(latest, Math.max(earliest, error)) - earliest)) /
		(latest - earliest);

/** Stacks dots that would overlap on a phone. */
export function placeMisses(scored: ScoredRelease[], i: number) {
	const placed: { x: number; level: number; release: ScoredRelease }[] = [];
	const dots = scored
		.filter(({ forecasts }) => forecasts[i])
		.map((release) => {
			const error = release.forecasts[i]!.error;
			return { release, x: error == null ? 96 : position(error) };
		})
		.sort((a, b) => a.x - b.x);
	for (const dot of dots) {
		let level = 0;
		while (
			placed.some(
				(other) => other.level === level && Math.abs(other.x - dot.x) < 3,
			)
		) {
			level += 1;
		}
		placed.push({ ...dot, level });
	}
	return placed;
}

function describe(error: number | null) {
	if (error == null) return "No date yet";
	if (error === 0) return "Right day";
	const count = Math.abs(error);
	return `${count} day${count === 1 ? "" : "s"} too ${error < 0 ? "early" : "late"}`;
}

/** One dot for each release: how far off the expected date was. */
export function MissChart(props: {
	scored: ScoredRelease[];
	i: number;
	/** Room for the tallest stack, so charts side by side line up. */
	levels: number;
	label: string;
}) {
	const dots = placeMisses(props.scored, props.i);
	const floor = 8 + props.levels * step;
	const height = floor + 24;
	const y = (level: number) => floor - 7 - level * step;
	const ticks = [
		{ x: position(-30), label: "−30" },
		{ x: position(0), label: "0" },
		{ x: position(30), label: "+30" },
		{ x: position(60), label: "+60" },
		{ x: 96, label: "None" },
	];
	return (
		<div class="miss-chart">
			<svg
				class="drawing"
				role="img"
				aria-label={props.label}
				width="100%"
				height={height}
			>
				<line class="axis" x1="0" x2="100%" y1={floor} y2={floor} />
				<line
					class="guide"
					x1={`${position(0).toFixed(2)}%`}
					x2={`${position(0).toFixed(2)}%`}
					y1="0"
					y2={floor}
				/>
				{ticks.map(({ x, label }) => (
					<text class="quiet" x={`${x.toFixed(2)}%`} y={height - 7}>
						{label}
					</text>
				))}
				{dots.map(({ x, level, release }) => (
					<circle
						class={release.forecasts[props.i]?.expected ? undefined : "open"}
						cx={`${x.toFixed(2)}%`}
						cy={y(level)}
						r="5"
					/>
				))}
			</svg>
			<div aria-hidden="true">
				{dots.map(({ x, level, release }) => {
					const forecast = release.forecasts[props.i]!;
					const side = x < 30 ? " start" : x > 60 ? " end" : "";
					return (
						<span
							class={`target${side}`}
							style={`inset-block-start:${y(level) - step / 2}px;inset-inline-start:${x.toFixed(2)}%`}
							tabindex="-1"
						>
							<span class="tip">
								{release.name}
								<small>{describe(forecast.error)}</small>
								<small>
									Expected{" "}
									{forecast.expected
										? formatDate(forecast.expected)
										: `after ${formatDate(forecast.lastDeadline)}`}
								</small>
								<small>Released {formatDate(release.released)}</small>
							</span>
						</span>
					);
				})}
			</div>
		</div>
	);
}

/** How often deadlines were met, for each band of odds given beforehand. */
export function OddsTable({ score }: { score: ReturnType<typeof scoreOdds> }) {
	return (
		<table class="odds-table">
			<thead>
				<tr>
					<th scope="col">Odds</th>
					<th scope="col">Came true</th>
					<th scope="col">
						<span class="bar" aria-hidden="true" />
					</th>
					<th scope="col">Times</th>
				</tr>
			</thead>
			<tbody>
				{score.bands.map(({ from, to, count, odds, happened }) => (
					<tr>
						<th scope="row">
							{from}–{to}%
						</th>
						<td>
							{count > 0 ? `${Math.round((100 * happened) / count)}%` : "—"}
						</td>
						<td>
							{count > 0 ? (
								<span
									class="bar"
									aria-hidden="true"
									style={`--share:${((100 * happened) / count).toFixed(1)}%;--odds:${(100 * odds).toFixed(1)}%`}
								/>
							) : null}
						</td>
						<td>
							{happened} of {count}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}
