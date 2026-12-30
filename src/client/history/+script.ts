import { render } from "./chart";
import { render as renderIndex } from "./index-chart";

// The charts draw their text on a canvas, so they need the page font first.
await document.fonts.ready;
for (const element of document.querySelectorAll<HTMLElement>(
	"[data-valuation-history]",
)) {
	render(element);
}
for (const element of document.querySelectorAll<HTMLElement>(
	"[data-index-history]",
)) {
	renderIndex(element);
}
