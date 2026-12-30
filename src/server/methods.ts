// A macro: Bun runs it while bundling and keeps only its result, so neither
// the Markdown processor nor KaTeX is part of the server.
import { readMethods } from "@/server/read-methods" with { type: "macro" };

export const methods = await readMethods();

export function getMethod(name: string) {
	return methods.find((method) => method.name === name);
}
