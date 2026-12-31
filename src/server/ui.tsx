import { client } from "crumpet";
import { Render, type JSX } from "ovr";
import mono from "@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2";
import sans from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2";
import iconFile from "@/assets/rai-icon.svg";
import ogFile from "@/assets/rai-og.png";
import touchFile from "@/assets/rai-touch.png";

/** The logo, in the color of the text around it so that it suits dark mode. */
export function Mark() {
	return (
		<svg viewBox="0 0 64 64" width="20" height="20" aria-hidden="true">
			<path
				fill="currentColor"
				d="M51.5 13.3C45.6 7 36.7 4.2 27.4 5.8 14.7 8 5.2 19.3 5.2 32.5c0 14.8 11.8 26.7 26.6 26.7 14.8 0 26.7-11.9 26.7-26.7 0-5.4-1.6-10.5-4.4-14.7l-10.8 9.1c.7 1.7 1.1 3.5 1.1 5.5 0 7-5.6 12.7-12.7 12.7S19 39.4 19 32.4s5.7-12.7 12.7-12.7c3.5 0 6.7 1.4 9 3.7l10.8-10.1Z"
			/>
		</svg>
	);
}

/** The address of the site, for links that must be absolute. */
const origin = "https://rai.robino.dev";

/** Preloads fonts the first screen uses, at the stylesheet's addresses. */
export function Fonts({ files }: { files: string[] }) {
	return files.map((file) => (
		<link
			rel="preload"
			href={client.url(file)}
			as="font"
			type="font/woff2"
			crossorigin="anonymous"
		/>
	));
}

/**
 * The document around every page. It holds nothing that has to be waited for,
 * so its head is sent at once, and the browser loads styles, fonts, and scripts
 * while the page's data is still loading.
 */
export function Layout(props: {
	title: string;
	description?: string;
	navigation: JSX.Element;
	/** Fonts this page needs besides the two every page uses. */
	fonts?: string[];
	/** Client entry points this page needs besides the shared ones. */
	entries?: string[];
	children?: JSX.Element;
}) {
	const title = `${props.title} · Rai`;
	const description =
		props.description ??
		"Rai turns prediction-market odds into plain estimates, from what a company is worth to when the next AI model will ship.";
	const image = new URL(client.url(ogFile), origin).href;

	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1.0" />
				<meta name="application-name" content="Rai" />
				<meta name="apple-mobile-web-app-title" content="Rai" />
				<meta
					name="theme-color"
					content="#fff"
					media="(prefers-color-scheme: light)"
				/>
				<meta
					name="theme-color"
					content="#000"
					media="(prefers-color-scheme: dark)"
				/>
				<meta name="description" content={description} />
				<meta property="og:type" content="website" />
				<meta property="og:site_name" content="Rai" />
				<meta property="og:locale" content="en_US" />
				<meta property="og:title" content={title} />
				<meta property="og:description" content={description} />
				<meta property="og:image" content={image} />
				<meta property="og:image:type" content="image/png" />
				<meta property="og:image:width" content="1200" />
				<meta property="og:image:height" content="630" />
				<meta
					property="og:image:alt"
					content="Rai — estimates from prediction markets"
				/>
				<meta name="twitter:card" content="summary_large_image" />
				<meta name="twitter:title" content={title} />
				<meta name="twitter:description" content={description} />
				<meta name="twitter:image" content={image} />
				<meta
					name="twitter:image:alt"
					content="Rai — estimates from prediction markets"
				/>
				{/* a tile, because not every browser recolors an icon in dark mode */}
				<link rel="icon" href={client.url(iconFile)} type="image/svg+xml" />
				<link rel="apple-touch-icon" href={client.url(touchFile)} />
				{/* before the scripts, which would compete with them */}
				<Fonts files={[sans, mono, ...(props.fonts ?? [])]} />
				{Render.raw({
					markup: client.head(
						"src/client/+style.css",
						"src/client/analytics/+script.ts",
						...(props.entries ?? []),
					),
				})}
				<script type="speculationrules">
					{Render.raw({
						markup: JSON.stringify({
							prefetch: [
								{
									where: {
										and: [
											{ href_matches: "/*" },
											{
												not: {
													selector_matches:
														'a[href^="#"], [target="_blank"], [download], [rel~="nofollow"]',
												},
											},
										],
									},
									eagerness: "moderate",
								},
							],
						}),
					})}
				</script>
				<title>{title}</title>
			</head>
			<body>
				<a class="button skip-link" href="#content">
					Skip to content
				</a>
				<header>{props.navigation}</header>
				{props.children}
				<footer>
					<p>
						Independent research from public prediction-market data. Not
						investment advice. Open source on{" "}
						<a href="https://github.com/rossrobino/rai">GitHub</a>.
					</p>
				</footer>
			</body>
		</html>
	);
}

/** A plain list of labels and values. */
export function Facts({ rows }: { rows: [string, string][] }) {
	return (
		<dl>
			{rows.map(([label, value]) => (
				<div>
					<dt>{label}</dt>
					<dd>{value}</dd>
				</div>
			))}
		</dl>
	);
}
