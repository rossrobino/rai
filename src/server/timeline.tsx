import { formatDate } from "@/server/model";
import { labs, type PastRelease, type Release } from "@/server/releases";

/** How much of the timeline is past and future, in months. */
const monthsBack = 5;
const monthsAhead = 6;

/** Vertical distance between dots that would otherwise overlap, in pixels. */
const lane = 12;
/** Dots closer than this share of the width go into separate lanes. */
const crowded = 3.5;

const list = new Intl.ListFormat("en-US");

/** The first moment of a month relative to a date's own month. */
function monthStart(date: Date, offset: number) {
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1);
}

/** Puts each position in the first lane with room for it. */
export function assignLanes(positions: number[]) {
	const last: number[] = [];
	return positions.map((position) => {
		const free = last.findIndex((end) => position - end >= crowded);
		const chosen = free === -1 ? last.length : free;
		last[chosen] = position;
		return chosen;
	});
}

/** The first day the timeline shows. */
export function timelineStart(now = new Date()) {
	return new Date(monthStart(now, -monthsBack));
}

/** Sorts what each lab has released and may release into rows of dots. */
export function timelineRows(
	past: PastRelease[],
	upcoming: Release[],
	now = new Date(),
) {
	const from = monthStart(now, -monthsBack);
	const to = monthStart(now, monthsAhead + 1);
	const x = (date: string | number) =>
		(100 * (new Date(date).getTime() - from)) / (to - from);
	const shown = (date: string) => x(date) >= 0 && x(date) <= 100;

	const months = Array.from(
		{ length: monthsBack + monthsAhead + 1 },
		(_, i) => {
			const time = monthStart(now, i - monthsBack);
			return {
				x: x(time),
				label: new Date(time).toLocaleDateString("en-US", {
					month: "short",
					timeZone: "UTC",
				}),
			};
		},
	);

	const rows = labs.flatMap((lab) => {
		const released = past
			.filter((release) => release.lab === lab.slug && shown(release.date))
			.map(({ name, date }) => ({ name, date, x: x(date), window: null }));
		const expected = upcoming.flatMap((release) => {
			const { name, median: date, early, late, lastDeadline } = release;
			if (release.lab !== lab.slug || !date || !early || !shown(date))
				return [];
			return {
				name,
				date,
				x: x(date),
				window: [x(early), Math.min(100, x(late ?? lastDeadline))] as const,
			};
		});
		const dots = [...released, ...expected].sort((a, b) => a.x - b.x);
		if (dots.length === 0) return [];
		const lanes = assignLanes(dots.map((dot) => dot.x));
		return {
			lab: lab.name,
			lanes: Math.max(...lanes) + 1,
			dots: dots.map((dot, i) => ({ ...dot, lane: lanes[i] ?? 0 })),
		};
	});
	return { rows, months, today: x(now.getTime()) };
}

type Row = ReturnType<typeof timelineRows>["rows"][number];

function describe({ lab, dots }: Row) {
	const last = dots.findLast(({ window }) => !window)?.date;
	const latest = dots.filter(({ window, date }) => !window && date === last);
	const next = dots.find(({ window }) => window);
	return [
		last
			? `${lab} last released ${list.format(latest.map(({ name }) => name))} on ${formatDate(last)}.`
			: `${lab} has no recent release with a market.`,
		next ? `Next may be ${next.name}, around ${formatDate(next.date)}.` : "",
	]
		.join(" ")
		.trim();
}

/**
 * Names each dot while it is pointed at or tapped. The targets are larger than
 * the dots. Screen readers get the row's description and the table instead.
 */
function Labels({ row, y }: { row: Row; y: (lane: number) => number }) {
	const height = row.lanes === 1 ? 28 : lane;
	return (
		<div aria-hidden="true">
			{row.dots.map((dot) => (
				<span
					class={dot.x < 20 ? "start" : dot.x > 65 ? "end" : undefined}
					style={`block-size:${height}px;inset-block-start:${y(dot.lane) - height / 2}px;inset-inline-start:${dot.x.toFixed(2)}%`}
					tabindex="-1"
				>
					<span>
						{dot.name}
						<small>
							{dot.window ? "Expected" : "Released"} {formatDate(dot.date)}
						</small>
					</span>
				</span>
			))}
		</div>
	);
}

/** What each lab released lately and may release next, on a shared time axis. */
export function Timeline(props: {
	past: PastRelease[];
	upcoming: Release[];
	now?: Date;
}) {
	const { rows, months, today } = timelineRows(
		props.past,
		props.upcoming,
		props.now,
	);
	if (rows.length === 0) return null;

	return (
		<figure class="timeline">
			<div aria-hidden="true">
				<span />
				<svg class="drawing" width="100%" height="20">
					<text x={`${today}%`} y="12">
						Today
					</text>
				</svg>
			</div>
			{rows.map((row) => {
				const height = Math.max(28, row.lanes * lane + 12);
				const y = (index: number) =>
					height / 2 + (index - (row.lanes - 1) / 2) * lane;
				return (
					<div>
						<span aria-hidden="true">{row.lab}</span>
						<div>
							<svg
								class="drawing"
								role="img"
								aria-label={describe(row)}
								width="100%"
								height={height}
							>
								<line class="axis" x1="0" x2="100%" y1={height} y2={height} />
								<line
									class="guide"
									x1={`${today}%`}
									x2={`${today}%`}
									y1="0"
									y2={height}
								/>
								{row.dots.map(({ window, lane }) =>
									window ? (
										<line
											class="range"
											x1={`${window[0]}%`}
											x2={`${window[1]}%`}
											y1={y(lane)}
											y2={y(lane)}
										/>
									) : null,
								)}
								{row.dots.map((dot) => (
									<circle
										class={dot.window ? "open" : undefined}
										cx={`${dot.x}%`}
										cy={y(dot.lane)}
										r="4"
									/>
								))}
							</svg>
							<Labels row={row} y={y} />
						</div>
					</div>
				);
			})}
			<div aria-hidden="true">
				<span />
				<svg class="drawing" width="100%" height="20">
					{months.map(({ x, label }, i) => (
						<text
							class={`quiet start${i % 2 ? " minor" : ""}`}
							x={`${x}%`}
							y="16"
						>
							{label}
						</text>
					))}
				</svg>
			</div>
			<figcaption>
				Filled dots are past releases. Open dots are expected dates, and their
				lines run from a 25% to a 75% chance. Models without a date yet are only
				in the list.
			</figcaption>
		</figure>
	);
}
