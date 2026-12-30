import { katex } from "@mdit/plugin-katex";
import { Processor } from "@robino/md";
import { MethodSchema } from "@/server/method-schema";

/** Renders the methodology documents, in order. */
export async function readMethods() {
	const processor = new Processor({ plugins: [katex] });
	const directory = `${import.meta.dir}/../content/methods`;
	const files = await Array.fromAsync(new Bun.Glob("*.md").scan(directory));
	const methods = await Promise.all(
		files.map(async (file) => {
			const source = await Bun.file(`${directory}/${file}`).text();
			const { html, headings, frontmatter } = await processor.process(
				source,
				MethodSchema,
			);
			return {
				name: file.slice(0, -3),
				content: { html, headings, frontmatter },
			};
		}),
	);
	return methods.sort(
		(a, b) => a.content.frontmatter.order - b.content.frontmatter.order,
	);
}
