import { Render } from "ovr";
import { formatDate } from "@/server/model";
import { makers } from "@/server/products";
import {
	labs,
	releaseFamily,
	releaseVersion,
	type Lab,
	type PastRelease,
	type Release,
} from "@/server/releases";

/** How much of the timeline is past and future, in months. */
const monthsBack = 11;
const monthsAhead = 6;

/** Vertical distance between dots that would otherwise overlap, in pixels. */
const lane = 10;
/** Dots closer than this share of the width go into separate lanes. */
const crowded = 1.2;
/** Share of the width that one character of a version takes up. */
const character = 0.8;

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

/** Drops the versions that have no room, keeping the later one of two. */
export function assignVersions(dots: Array<{ x: number; name: string }>) {
	let edge = Infinity;
	return dots
		.toReversed()
		.map(({ x, name }) => {
			const version = releaseVersion(name);
			const half = ((version.length + 0.5) * character) / 2;
			if (!version || x + half > edge) return "";
			edge = x - half;
			return version;
		})
		.reverse();
}

interface Dot {
	name: string;
	date: string;
	x: number;
	/** When an expected release is likely, or null for a past release. */
	window: readonly [number, number] | null;
	/** Set when it is not expected within the chart, and drawn as an arrow. */
	later?: "dated" | "undated";
}

function when({ date, window, later }: Dot) {
	const label =
		later === "undated" ? "After" : window || later ? "Expected" : "Released";
	return `${label} ${formatDate(date)}`;
}

/** Joins the dots that would overlap on a single line. */
export function joinDots(dots: Dot[]) {
	const joined: Array<{
		x: number;
		expected: boolean;
		later: boolean;
		dots: Dot[];
	}> = [];
	for (const dot of dots) {
		const last = joined.at(-1);
		const expected = dot.window != null;
		const later = dot.later != null;
		if (
			last &&
			last.expected === expected &&
			last.later === later &&
			(later || dot.x - last.x < crowded)
		) {
			last.dots.push(dot);
		} else {
			joined.push({ x: dot.x, expected, later, dots: [dot] });
		}
	}
	return joined;
}

/** The first day the timeline shows. */
export function timelineStart(now = new Date()) {
	return new Date(monthStart(now, -monthsBack));
}

interface Releases {
	past: PastRelease[];
	upcoming: Release[];
}

const noReleases: Releases = { past: [], upcoming: [] };

/**
 * Sorts what each lab has released and may release into rows of dots, with a
 * row for each of the lab's lines of models. Products get a row each. Releases
 * without a date in the chart are at its end.
 */
export function timelineRows(
	past: PastRelease[],
	upcoming: Release[],
	now = new Date(),
	products = noReleases,
) {
	const from = monthStart(now, -monthsBack);
	const to = monthStart(now, monthsAhead + 1);
	const x = (date: string | number) =>
		(100 * (new Date(date).getTime() - from)) / (to - from);
	const shown = (date: string) => x(date) >= 0 && x(date) <= 100;

	const months = Array.from(
		{ length: monthsBack + monthsAhead + 1 },
		(_, i) => {
			const time = new Date(monthStart(now, i - monthsBack));
			const january = time.getUTCMonth() === 0;
			return {
				x: x(time.getTime()),
				label: january
					? String(time.getUTCFullYear())
					: time.toLocaleDateString("en-US", {
							month: "short",
							timeZone: "UTC",
						}),
			};
		},
	);

	const group = (
		lab: Pick<Lab, "slug" | "name"> & Partial<Lab>,
		from: Releases,
	) => {
		const { slug, main = "", families: known = [] } = lab;
		const model = { ...lab, main, families: known } as Lab;
		const released = from.past
			.filter((release) => release.lab === slug && shown(release.date))
			.map(({ name, date }) => ({ name, date, x: x(date), window: null }));
		const expected = from.upcoming.flatMap((release) => {
			const { name, median: date, early, late, lastDeadline } = release;
			if (release.lab !== slug || !date || !early || !shown(date)) return [];
			return {
				name,
				date,
				x: x(date),
				window: [x(early), Math.min(100, x(late ?? lastDeadline))] as const,
			};
		});
		const later = from.upcoming.flatMap((release): Dot[] => {
			const { name, median, lastDeadline } = release;
			if (release.lab !== slug || (median && shown(median))) return [];
			return [
				{
					name,
					date: median ?? lastDeadline,
					x: 100,
					window: null,
					later: median ? "dated" : "undated",
				},
			];
		});
		const dots: Dot[] = [
			...[...released, ...expected].sort((a, b) => a.x - b.x),
			...later,
		];
		const families = Map.groupBy(dots, ({ name }) =>
			main ? releaseFamily(name, model) : name,
		);
		// The numbered line is first, and lines Rai does not know yet are last.
		const order = new Set([main, ...known, ...families.keys()]);
		const rows = [...order].flatMap((family) => {
			const dots = families.get(family);
			if (!dots) return [];
			// An arrow goes under a line that reaches the end of the chart.
			const full = dots.some(({ window }) => window && window[1] > 97);
			const lanes = assignLanes(dots.map((dot) => dot.x)).map((lane, i) =>
				full && dots[i]?.later ? lane + 1 : lane,
			);
			// A product's row already has its full name.
			const versions = main
				? assignVersions(dots.filter(({ later }) => !later))
				: [];
			return {
				family,
				lanes: Math.max(...lanes) + 1,
				dots: dots.map((dot, i) => ({
					...dot,
					lane: lanes[i] ?? 0,
					version: versions[i] ?? "",
				})),
			};
		});
		return rows.length > 0 ? { lab: lab.name, rows, line: joinDots(dots) } : [];
	};
	return {
		groups: labs.flatMap((lab) => group(lab, { past, upcoming })),
		products: makers.flatMap(({ slug, name }) =>
			group({ slug, name }, products),
		),
		months,
		today: x(now.getTime()),
	};
}

type Group = ReturnType<typeof timelineRows>["groups"][number];
type Row = Group["rows"][number];

function describe(lab: string, { family, dots }: Row) {
	const last = dots.findLast(({ window, later }) => !window && !later);
	const next = dots.find(({ window, later }) => window || later);
	const parts = [
		last ? `last released ${last.name} on ${formatDate(last.date)}` : "",
		next
			? `next may be ${next.name}, ${next.later === "undated" ? "after" : "around"} ${formatDate(next.date)}`
			: "",
	];
	return `${lab === family ? lab : `${lab} ${family}`}: ${parts.filter(Boolean).join("; ")}.`;
}

/**
 * Names a dot while it is pointed at or tapped. The target is larger than the
 * dot. Screen readers get the row's description and the table instead.
 */
function Target(props: { dots: Dot[]; x: number; y: number; height: number }) {
	const { dots, x, y, height } = props;
	const days = Map.groupBy(dots, when);
	return (
		<span
			class={`target${x < 12 ? " start" : x > 85 ? " end" : ""}`}
			style={`block-size:${height}px;inset-block-start:${y - height / 2}px;inset-inline-start:${x < 100 ? `${x.toFixed(2)}%` : "calc(100% - 9px)"}`}
			tabindex="-1"
		>
			<span class="tip">
				{[...days].map(([day, dots]) => (
					<>
						{dots.map(({ name }, i) => (
							<>
								{i > 0 ? ", " : ""}
								<span>{name}</span>
							</>
						))}
						<small>{day}</small>
					</>
				))}
			</span>
		</span>
	);
}

/** Points past the end of the chart. */
function Arrow({ y }: { y: number }) {
	return (
		<svg x="100%" overflow="visible">
			<path d={`M-13 ${y}h12m-4-4l4 4l-4 4`} />
		</svg>
	);
}

/** Everything a lab released and may release, on one line. */
function LabLine({ line }: { line: Group["line"] }) {
	return (
		<div aria-hidden="true">
			<svg class="drawing" width="100%" height="32">
				{line.map(({ x, expected, later }) =>
					later ? (
						<Arrow y={16} />
					) : (
						<circle
							class={expected ? "open" : undefined}
							cx={`${x.toFixed(2)}%`}
							cy="16"
							r="4"
						/>
					),
				)}
			</svg>
			{line.map(({ x, dots }) => (
				<Target dots={dots} x={x} y={16} height={24} />
			))}
		</div>
	);
}

function TimelineRow({ lab, row }: { lab: string; row: Row }) {
	const y = (index: number) => 21 + index * lane;
	return (
		<div class="line">
			<span aria-hidden="true">{row.family}</span>
			<div>
				<svg
					class="drawing"
					role="img"
					aria-label={describe(lab, row)}
					width="100%"
					height={y(row.lanes - 1) + 8}
				>
					{row.dots.map(({ window, lane }) =>
						window ? (
							<line
								class="range"
								x1={`${window[0].toFixed(2)}%`}
								x2={`${window[1].toFixed(2)}%`}
								y1={y(lane)}
								y2={y(lane)}
							/>
						) : null,
					)}
					{row.dots.map((dot) => (
						<>
							{dot.later ? (
								<Arrow y={y(dot.lane)} />
							) : (
								<circle
									class={dot.window ? "open" : undefined}
									cx={`${dot.x.toFixed(2)}%`}
									cy={y(dot.lane)}
									r="4"
								/>
							)}
							{dot.version ? (
								<text aria-hidden="true" x={`${dot.x.toFixed(2)}%`} y="12">
									{dot.version}
								</text>
							) : null}
						</>
					))}
				</svg>
				<div aria-hidden="true">
					{row.dots.map((dot) => (
						<Target
							dots={[dot]}
							x={dot.x}
							y={y(dot.lane)}
							height={row.lanes === 1 ? 24 : lane}
						/>
					))}
				</div>
			</div>
		</div>
	);
}

/**
 * Starts the timeline at today instead of a year ago, and keeps each label
 * inside the part that is in view.
 */
const script = `{
	const view = document.currentScript.previousElementSibling;
	view.scrollLeft = view.scrollWidth * TODAY - view.clientWidth * 0.55;
	const align = ({ target }) => {
		const dot = target.closest(".target");
		if (!dot) return;
		const half = dot.firstElementChild.offsetWidth / 2;
		const box = view.getBoundingClientRect();
		const names = view.querySelector("summary > span").offsetWidth;
		const { left, width } = dot.getBoundingClientRect();
		const x = left + width / 2 - box.left;
		const end = x + half > view.clientWidth;
		dot.classList.toggle("end", end);
		dot.classList.toggle("start", !end && x - half < names);
	};
	view.addEventListener("pointerover", align);
	view.addEventListener("focusin", align);
}`;

function TimelineScript({ today }: { today: number }) {
	return Render.raw({
		markup: `<script>${script.replace("TODAY", (today / 100).toFixed(3))}</script>`,
		markdown: "",
	});
}

function LabRows({ lab, rows, line }: Group) {
	return (
		<details>
			<summary>
				<span>{lab}</span>
				<LabLine line={line} />
			</summary>
			{rows.map((row) => (
				<TimelineRow lab={lab} row={row} />
			))}
		</details>
	);
}

/** What each lab released lately and may release next, on a shared time axis. */
export function Timeline(props: {
	past: PastRelease[];
	upcoming: Release[];
	products?: Releases;
	now?: Date;
}) {
	const { groups, products, months, today } = timelineRows(
		props.past,
		props.upcoming,
		props.now,
		props.products,
	);
	if (groups.length + products.length === 0) return null;

	const last = new Date(
		monthStart(props.now ?? new Date(), monthsAhead),
	).toLocaleDateString("en-US", {
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	});
	const names = (y: number) =>
		months.map(({ x, label }) => (
			<text class="quiet start" x={`${(x + 0.3).toFixed(2)}%`} y={y}>
				{label}
			</text>
		));
	return (
		<figure class="timeline">
			<div
				class="scroller"
				role="group"
				aria-label="Release timeline"
				tabindex="0"
			>
				<div>
					<div class="grid" aria-hidden="true">
						<svg class="drawing" width="100%" height="100%">
							{months.map(({ x }) => (
								<line
									class="axis"
									x1={`${x.toFixed(2)}%`}
									x2={`${x.toFixed(2)}%`}
									y1="18"
									y2="100%"
								/>
							))}
							<line
								class="guide"
								x1={`${today.toFixed(2)}%`}
								x2={`${today.toFixed(2)}%`}
								y1="18"
								y2="100%"
							/>
							<text x={`${today.toFixed(2)}%`} y="12">
								Today
							</text>
						</svg>
					</div>
					<div class="months" aria-hidden="true">
						<svg class="drawing" width="100%" height="36">
							{names(30)}
						</svg>
					</div>
					{groups.map(LabRows)}
					{products.length > 0 ? (
						<>
							<h2>
								<span>Products</span>
							</h2>
							{products.map(LabRows)}
						</>
					) : null}
					<div class="months" aria-hidden="true">
						<svg class="drawing" width="100%" height="20">
							{names(14)}
						</svg>
					</div>
				</div>
			</div>
			<TimelineScript today={today} />
			<figcaption>
				Filled dots are past releases and open dots are expected dates. Open a
				lab or company to see each model or product, with a line from a 25% to a
				75% chance. An arrow is a release without a date by {last}.
			</figcaption>
		</figure>
	);
}
