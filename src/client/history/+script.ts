const elements = document.querySelectorAll<HTMLElement>(
	"[data-valuation-history]",
);

if (elements.length > 0) {
	// The chart draws its text on a canvas, so it needs the page font first.
	void Promise.all([import("./chart"), document.fonts.ready]).then(
		([{ render }]) => {
			for (const element of elements) render(element);
		},
	);
}
