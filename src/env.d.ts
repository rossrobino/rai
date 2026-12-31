// Files that Bun copies into the build. An import is the file's path, which
// `client.url()` turns into its address.
declare module "*.woff2" {
	const file: string;
	export default file;
}
declare module "*.svg" {
	const file: string;
	export default file;
}
declare module "*.png" {
	const file: string;
	export default file;
}

// Imported as text, with `with { type: "text" }`.
declare module "*.sql" {
	const text: string;
	export default text;
}

declare namespace NodeJS {
	interface ProcessEnv {
		ALPHA_VANTAGE_API_KEY?: string;
	}
}
