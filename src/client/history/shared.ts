export const day = 86_400_000;

export const date = new Intl.DateTimeFormat("en-US", {
	timeZone: "America/New_York",
	month: "short",
	day: "numeric",
	year: "2-digit",
});
export const shortDate = new Intl.DateTimeFormat("en-US", {
	timeZone: "America/New_York",
	month: "short",
	day: "numeric",
});

/** Reads a color token as a value a canvas can draw. */
export function resolve(element: HTMLElement, token: string) {
	const color = element.style.color;
	element.style.color = `var(${token})`;
	const value = getComputedStyle(element).color;
	element.style.color = color;
	return value;
}

/** Marks the pressed button in a group. */
export function toggle(buttons: NodeListOf<HTMLButtonElement>, value: string) {
	for (const button of buttons) {
		button.setAttribute(
			"aria-pressed",
			String(
				button.dataset.historyView === value ||
					button.dataset.historyRange === value,
			),
		);
	}
}
