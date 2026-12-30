import { LineChart } from "echarts/charts";
import {
	AxisPointerComponent,
	GridComponent,
	MarkLineComponent,
} from "echarts/components";
import { init, use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import type { IndexHistory } from "@/server/history";
import { date, day, resolve, shortDate, toggle } from "./shared";

use([
	AxisPointerComponent,
	LineChart,
	GridComponent,
	MarkLineComponent,
	CanvasRenderer,
]);

type Source = Omit<IndexHistory, "companies"> & {
	companies: (IndexHistory["companies"][number] & { name: string })[];
};

/**
 * Sets the index to 100 at the first visible day. A company starts there too,
 * or on the index if it joined later, so its line shows how it did since.
 */
export function rebase(source: Source, start: number) {
	const from = source.index.findIndex(
		(value, i) => i >= start && value != null,
	);
	const base = source.index[from] ?? 100;
	const index = source.index.map((value, i) =>
		i < start || value == null ? null : (value / base) * 100,
	);
	const companies = source.companies.map(({ values }) => {
		const joined = values.findIndex(
			(value, i) => i >= start && value != null && index[i] != null,
		);
		const first = values[joined];
		const level = index[joined];
		return values.map((value, i) =>
			i < start || value == null || !first || level == null
				? null
				: (value / first) * level,
		);
	});
	return { index, companies };
}

export function render(element: HTMLElement) {
	const panel = element.closest<HTMLElement>(".history-chart-panel");
	const json = panel?.querySelector<HTMLScriptElement>(
		'script[type="application/json"]',
	);
	const readout = panel?.querySelector<HTMLElement>("[data-index-readout]");
	if (!panel || !json?.textContent || !readout) return;

	const source: Source = JSON.parse(json.textContent);
	const times = source.dates.map((value) => new Date(value).getTime());
	const lastTime = times.at(-1) ?? 0;
	const accent = resolve(element, "--foreground");
	const faint = resolve(element, "--faint");
	const muted = resolve(element, "--muted");
	const line = resolve(element, "--line");
	const ranges = panel.querySelectorAll<HTMLButtonElement>(
		"[data-history-range]",
	);
	const rows = new Map(
		[
			...document.querySelectorAll<HTMLAnchorElement>(
				'.companies a[href^="/companies/"]',
			),
		].map((row) => [row.pathname.split("/").at(-1) ?? "", row]),
	);
	const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

	let start = 0;
	let compact = element.clientWidth < 620;
	let { index, companies } = rebase(source, start);
	let active: number | null = null;

	element.replaceChildren();
	const chart = init(element, undefined, { renderer: "canvas" });

	const dot = document.createElement("div");
	const label = document.createElement("span");
	const detail = document.createElement("small");
	const title = document.createTextNode("");
	dot.className = "chart-point";
	dot.hidden = true;
	label.className = "tip";
	label.append(title, detail);
	dot.append(label);
	element.append(dot);

	/** Marks a day on a line and names the line there. The index has no slot. */
	function mark(slot: number | null, i: number) {
		const values = slot == null ? index : (companies[slot] ?? []);
		const value = values[i];
		if (value == null) return unmark();
		const [x = 0, y = 0] = chart.convertToPixel("grid", [times[i] ?? 0, value]);
		title.data =
			slot == null ? "Rai Index" : (source.companies[slot]?.name ?? "");
		detail.textContent = `${value.toFixed(1)} · ${shortDate.format(times[i])}`;
		const side = x < 90 ? " start" : x > element.clientWidth - 90 ? " end" : "";
		dot.className = `chart-point${side}`;
		dot.style.insetInlineStart = `${x}px`;
		dot.style.insetBlockStart = `${y}px`;
		dot.hidden = false;
	}

	function unmark() {
		dot.hidden = true;
	}

	/** Names what is under the pointer, or the latest day when nothing is. */
	function read(i = times.length - 1) {
		const values: [string, number | null | undefined][] = [
			[compact ? "Index" : "Rai Index", index[i]],
		];
		const company = active == null ? undefined : source.companies[active];
		if (active != null && company) {
			values.push([company.name, companies[active]?.[i]]);
		}
		readout?.replaceChildren(
			[
				(compact ? shortDate : date).format(times[i]),
				...values.map(
					([name, value]) =>
						`${name} ${value == null ? "—" : value.toFixed(1)}`,
				),
			].join(" · "),
		);
	}

	function style(i: number) {
		const chosen = i === active;
		return {
			lineStyle: { color: chosen ? muted : faint, width: chosen ? 2 : 1 },
			z: chosen ? 2 : 1,
		};
	}

	function activate(next: number | null) {
		if (next === active) return;
		const row = (i: number | null) =>
			i == null ? undefined : rows.get(source.companies[i]?.slug ?? "");
		row(active)?.removeAttribute("data-active");
		row(next)?.setAttribute("data-active", "");
		active = next;
		chart.setOption({
			series: source.companies.map(({ slug }, i) => ({
				id: slug,
				...style(i),
			})),
		});
	}

	function update() {
		({ index, companies } = rebase(source, start));
		const points = (values: (number | null)[]) =>
			values.flatMap((value, i) => (i < start ? [] : [[times[i], value]]));
		const revision =
			source.revision != null && source.revision > start
				? times[source.revision]
				: undefined;
		chart.setOption(
			{
				textStyle: { fontFamily: getComputedStyle(element).fontFamily },
				animation: !reduced,
				animationDuration: 260,
				animationDurationUpdate: 120,
				grid: { containLabel: true, left: 8, right: 12, top: 24, bottom: 8 },
				xAxis: {
					type: "time",
					minInterval: day,
					splitNumber: compact ? 3 : 6,
					axisLabel: {
						color: muted,
						formatter: (value: number) =>
							(compact ? shortDate : date).format(new Date(value)),
						hideOverlap: true,
					},
					axisLine: { lineStyle: { color: line } },
					axisPointer: {
						show: true,
						snap: true,
						label: { show: false },
						lineStyle: { color: muted, type: "solid" },
						triggerTooltip: false,
					},
				},
				yAxis: {
					type: "value",
					scale: true,
					axisLabel: {
						color: muted,
						formatter: (value: number) => value.toFixed(0),
					},
					splitLine: { lineStyle: { color: line } },
				},
				series: [
					...source.companies.map(({ slug }, i) => ({
						id: slug,
						type: "line",
						data: points(companies[i] ?? []),
						emphasis: { disabled: true },
						symbol: "none",
						silent: true,
						...style(i),
					})),
					{
						id: "index",
						type: "line",
						data: points(index),
						emphasis: { disabled: true },
						lineStyle: { color: accent, width: 2.5 },
						markLine:
							revision == null
								? undefined
								: {
										data: [{ xAxis: revision }],
										label: {
											color: muted,
											formatter: "Methods updated",
											align: "right",
											position: "end",
										},
										lineStyle: { color: muted, type: "dashed", width: 1 },
										silent: true,
										symbol: "none",
									},
						symbol: "none",
						silent: true,
						z: 3,
					},
				],
			},
			true,
		);
		unmark();
		read();
	}

	/** Finds the day and the company line closest to the pointer. */
	function point(x: number, y: number) {
		if (!chart.containPixel("grid", [x, y])) return leave();
		const [time = 0] = chart.convertFromPixel("grid", [x, y]);
		let i = start;
		for (let j = start; j < times.length; j++) {
			if (Math.abs((times[j] ?? 0) - time) < Math.abs((times[i] ?? 0) - time)) {
				i = j;
			}
		}
		let nearest: number | null = null;
		let found = false;
		let distance = 24;
		for (const [j, values] of [index, ...companies].entries()) {
			const value = values[i];
			if (value == null) continue;
			const pixel = chart.convertToPixel("grid", [times[i] ?? 0, value])[1];
			const away = Math.abs((pixel ?? Infinity) - y);
			if (away < distance) {
				distance = away;
				found = true;
				// The first line is the index, which is always shown.
				nearest = j === 0 ? null : j - 1;
			}
		}
		activate(nearest);
		if (found) mark(nearest, i);
		else unmark();
		read(i);
	}

	function leave() {
		activate(null);
		unmark();
		read();
	}

	chart.getZr().on("mousemove", ({ offsetX, offsetY }) => {
		point(offsetX, offsetY);
	});
	chart.getZr().on("click", ({ offsetX, offsetY }) => {
		point(offsetX, offsetY);
	});
	// The pointer reaches a row before the chart reports that it left.
	let onRow = false;
	chart.getZr().on("globalout", () => {
		if (!onRow) leave();
	});

	for (const [i, { slug }] of source.companies.entries()) {
		const row = rows.get(slug);
		const enter = () => {
			onRow = true;
			activate(i);
			mark(i, companies[i]?.findLastIndex((value) => value != null) ?? -1);
			read();
		};
		const exit = () => {
			onRow = false;
			leave();
		};
		row?.addEventListener("pointerenter", enter);
		row?.addEventListener("focus", enter);
		row?.addEventListener("pointerleave", exit);
		row?.addEventListener("blur", exit);
	}
	for (const button of ranges) {
		button.addEventListener("click", () => {
			const week = button.dataset.historyRange === "week";
			start = week ? times.findIndex((time) => time >= lastTime - 7 * day) : 0;
			toggle(ranges, week ? "week" : "max");
			update();
		});
	}

	update();
	new ResizeObserver(() => {
		chart.resize();
		unmark();
		const next = element.clientWidth < 620;
		if (next === compact) return;
		compact = next;
		update();
	}).observe(element);
}
