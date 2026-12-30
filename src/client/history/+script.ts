import { render } from "./chart";

// The chart draws its text on a canvas, so it needs the page font first.
await document.fonts.ready;
for (const element of document.querySelectorAll<HTMLElement>(
	"[data-valuation-history]",
)) {
	render(element);
}
