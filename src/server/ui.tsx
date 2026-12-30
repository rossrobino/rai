import * as analyticsScript from "client:script/analytics";
import * as style from "client:style";
import { Render, type JSX } from "ovr";
import mono from "@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?no-inline";
import sans from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?no-inline";
import mark from "@/assets/rai-mark.svg?no-inline";
import og from "@/assets/rai-og.png?no-inline";
export function Layout(props: {
	title: string;
	description?: string;
	navigation: JSX.Element;
	head?: JSX.Element;
	children?: JSX.Element;
}) {
	const title = `${props.title} · Rai`;
	const description =
		props.description ??
		"Rai turns prediction-market odds into estimates: what private companies are worth, and when the next AI models will ship.";
	const image = new URL(og, "https://rai.robino.dev").href;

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
				<link rel="icon" href={mark} type="image/svg+xml" />
				{[sans, mono].map((font) => (
					<link
						rel="preload"
						href={font}
						as="font"
						type="font/woff2"
						crossorigin
					/>
				))}
				{Render.raw({ markup: style.tags })}
				{Render.raw({ markup: analyticsScript.tags })}
				{props.head}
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
						investment advice.
					</p>
				</footer>
			</body>
		</html>
	);
}

export { mark };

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
