# Rai

[Rai](https://rai.robino.dev) is an open-source site that turns prediction-market
odds into plain estimates. It covers what private companies are worth, when the
next AI models will ship, and what it will cost to rent an AI chip.

All of its odds come from one source, Polymarket. Rai stores one valuation of
each company a day in Turso, so changes can be followed over time. It also
stores the expected release dates and GPU prices, with the odds behind them.

## What Rai calculates

### Values

Rai implements two component methods and one ensemble:

1. **Prediction-market IPO ladder** — estimates an IPO-cap current equivalent
   from mutually exclusive first-day public market-cap outcomes. The future IPO
   branch is discounted; without an IPO, the company is worth its
   valuation-targets estimate. If it has none, only the IPO odds are used and the
   estimate is labeled lower confidence.
2. **Valuation targets** — finds the current value that best explains the odds
   of a company’s valuation rising or falling to set levels by a deadline. Open
   targets for every deadline are fitted together.
3. **Rai current valuation ensemble** — averages current-equivalent methods
   within each evidence family using configured method weights, then combines
   the family estimates using configured family weights.

The headline value is the ensemble result. Component estimates, their
range, weights, assumptions, and source calculations remain visible for audit.
Polymarket is the only evidence family today, so each available method receives
equal total weight.

### Coverage maintains itself

`discoverCompanies` in `src/server/polymarket.ts` finds companies and markets
from Polymarket’s `privates` and `ipos` tags on every load:

- a company joins the board when it has an open market, and new deadlines are
  used as they open;
- markets in their last seven days, and IPO ladders with under $50,000 traded,
  are ignored;
- a company with no usable market shows its last estimate, with its date, for 14
  days, then leaves the board;
- a company leaves the board once Polymarket confirms its IPO.

Pages and history for companies that left stay available. Sectors, and names that
are not simply capitalized, are optional entries in `profiles` in
`src/server/companies.ts`.

`/api/status` lists anything that needs a person: a company left out of the
latest snapshot, a market whose format changed, or a missing snapshot. The
`market-status` workflow checks it daily and opens a GitHub issue, then closes it
after recovery. GitHub pauses scheduled workflows after 60 days without a commit.

When a change to the methods makes new values incomparable with old ones, set
`methodRevision` in `src/server/history.ts` to the first US Eastern day recorded
with the new methods. Changes are not measured across that date.

### Release dates

The releases page estimates when each major AI lab will ship its next models. It
discovers open Polymarket “released by” events through the
`ai-releases` tag, so new markets appear without configuration. Labs and their
tags are listed in `src/server/releases.ts`. The expected date is where the
fitted probability crosses 50%, interpolated linearly between deadlines. Rai
does not extrapolate past the last deadline.

Products such as Tesla’s Optimus have a section of their own on the same pages.
They come from open “released by”, “delivered by”, and similar events under the
tags of the companies in `src/server/products.ts`. To follow another company, add
it there. A deadline that has never traded and has a quote wider than 25 points is
ignored, because new markets open at about 2% to 98%.

Rai follows Anthropic, OpenAI, Google, SpaceXAI, Meta, DeepSeek, Alibaba,
Moonshot AI, Z.ai, Mistral, Microsoft, Amazon, and SSI. A new lab needs an entry
in `labs`, and shows up once it has a market or a past release. Amazon has no
release markets yet, so it only shows a past one.

Past releases in 2026 are listed in `src/server/release-history.ts`, mostly from
the labs’ own release notes. Later ones are added from the same tag: market rules
often name the previous model and its date, and settled markets give the rest.
The timeline shows each lab on one line, which opens to a row for each line of
models, such as Opus or Astra. A
model from a line that is not in `src/server/releases.ts` gets a new row.

### GPU rental prices

The GPU page estimates the average hourly rental price of each chip by month. It
discovers Polymarket’s “average rental price” events through the `ornn` tag, so
new chips and months appear without configuration. `src/server/gpu-prices.ts`
reads the price where the odds cross 50%, and a likely range from 25% to 75%.
Past months stay for a year once their markets settle. `/api/status` reports an
event whose rules have changed.

### IPO dates

The valuations page also lists when private companies may go public.
`src/server/ipos.ts` applies the release-date method to Polymarket’s “IPO by”
events and its list of companies that may go public before a year. A company with
one deadline gets its odds but no date.

### Accuracy

The accuracy page scores past forecasts of AI model releases
(`src/server/accuracy.ts`). It compares the odds 30 and 7 days before every
decided deadline with what happened, including models that are still not out, and
measures how far off the expected dates were for those that shipped. The note
above the chart and the list of releases comes from the same scores.

`src/server/forecast-history.ts` reads the odds of an earlier day. Up to December
31, 2026 they come from `src/server/forecast-backfill.json`, which
`scripts/backfill-forecasts.ts` collected once from Polymarket’s price history.
After that they come from the daily job’s own records. The releases and GPU pages
use the same history to show how a forecast has moved.

## Stack

- OVR routes, server components, schemas, and streaming
- Bun and [crumpet](https://github.com/rossrobino/crumpet) to serve and build
  (`build.ts`)
- TypeScript
- `@robino/md` with `@mdit/plugin-katex` and KaTeX, run at build time by a macro
  (`src/server/read-methods.ts`), so neither is part of the server
- Geist for text and Geist Mono for figures, self-hosted through Fontsource
- `src/client/uico.css`, a copy of [uico](https://uico.robino.dev) with a
  black-and-white theme, plus a small `+style.css`
- native `fetch` for Polymarket’s public Gamma and Data APIs
- Alpha Vantage’s daily equity API for the QQQ benchmark
- Drizzle ORM and Turso for historical observations
- Apache ECharts for client-side history charts

## Local development

```sh
bun install
bun run db:migrate
bun run dev
```

Copy `.env.example` to `.env` and configure:

- `TURSO_URL` — the Turso database URL;
- `TURSO_TOKEN` — a token with permission to read and write that database;
- `CRON_SECRET` — a long random value used to authenticate the snapshot route;
- `ALPHA_VANTAGE_API_KEY` — a free Alpha Vantage key used only by the daily
  snapshot job to retrieve QQQ closing prices.

Bun loads the local `.env` file. Browser code does not receive these values.
Restart the dev server after editing a document in `src/content/methods`.

Useful checks:

```sh
bun run check
bun test
bun run build
```

## Vercel deployment

`bun run build` writes a Vercel Build Output API bundle to `.vercel/output`, which
runs on Vercel’s Bun 1.4 runtime. `vercel.json` sets the Bun version of the build.

In Vercel, select the **Other** framework preset and leave the build and output
settings at their defaults. Vercel will run the package build script and use the
generated serverless function and static assets.

Set `TURSO_URL`, `TURSO_TOKEN`, `CRON_SECRET`, and `ALPHA_VANTAGE_API_KEY` in the
Vercel project before deploying. The generated deployment configuration registers
`/api/cron/snapshot-valuations` at `0 12 * * *`, or 12:00 UTC once per day. This
fits the Hobby plan’s daily cron limit. Vercel sends `CRON_SECRET` as a bearer
token; the route rejects unauthenticated requests and is marked `no-store`.

### Caching and streaming

`src/server/cache.ts` lets Vercel’s CDN keep each successful page and API response
for a day. The first visit after that still gets the saved page while a new one
renders. HTML and Markdown are kept apart by `Vary: Accept`. Errors, the snapshot
job, and `/api/status` are never cached.

Pages stream: the head and title are sent at once, and the browser loads fonts,
styles, and scripts while the market data loads. The cache header is therefore
sent before Rai knows whether the data will load. If some of it fails, call
`skipCache(c)`, and the page is deleted from the CDN by its cache tag about two
seconds after it was sent.

### Daily snapshot

The job writes one observation per US Eastern calendar date. Company pages read
the saved history during server rendering.
Repeated job requests on the same US Eastern calendar date are idempotent. The
same job makes one Alpha Vantage request and stores any previously unseen QQQ
daily closes returned by the compact `TIME_SERIES_DAILY` response. A QQQ failure
does not discard the primary valuation snapshot.

The job also saves every expected release date in `release_forecasts` and every
expected GPU price in `gpu_forecasts`, along with the odds they came from
(`src/server/forecasts.ts`). These are independent of the valuations, so a
failure of one leaves the others in place. It creates the two tables if they are
missing. `/api/status` reports a day on which nothing was saved.

## Public API

Open `/api` for the endpoint directory. The public read-only endpoints allow
cross-origin `GET` requests and use the same one-day cache as the site.
No API key is required.

Monetary values are expressed in millions of US dollars. Probabilities and
weights are decimal values from `0` to `1`. Each response includes this unit
metadata where numeric valuation data is returned.

- `/api/companies` lists the companies, their methods, and links.
- `/api/companies/:name` returns the current combined valuation and its method
  estimates.
- `/api/companies/:name/methods/:method` returns one method’s complete
  configuration, source observation, assumptions, and calculation.

## Routes

- `/` — links to the valuations, releases, and GPU pages
- `/valuations` — the Rai Index chart beside the current estimate for every
  company
- `/dashboard` — redirects to `/valuations`
- `/companies/:name` — a company’s estimate, history, and methods, with upcoming
  models if it is also an AI lab
- `/companies/:name?method=:method` — a method’s current calculation and audit
- `/api` — public API directory
- `/api/companies` — public company and method catalog
- `/api/companies/:name` — current combined company valuation as JSON
- `/api/companies/:name/methods/:method` — current method calculation as JSON
- `/api/cron/snapshot-valuations` — authenticated daily history writer
- `/api/status` — uncached health of the market data and daily snapshot
- `/methodology` — how values, dates, and prices are estimated, and every method
- `/methodology/:method` — build-time-rendered methodology document
- `/releases` — a chart of past and expected AI model releases for each lab, and
  tabs that link to the two pages below
- `/releases/list` — the expected dates in order, and a table of past releases
- `/releases/accuracy` — how past forecasts compared with what happened
- `/accuracy` — redirects to `/releases/accuracy`
- `/gpus` — a chart of the expected rental price of each chip by month, and a
  table of every month
- `/roadmap` — what may come next and what has shipped, both edited by hand in
  `src/server/roadmap.ts`

All internal links use OVR route anchors.

On wide screens the navigation sits to the left of the page, and on narrow ones
above it. Pages of text keep a readable width. A page whose `main` has the `wide`
class, such as `/valuations`, `/releases`, and `/gpus`, uses the whole width.

## Data model and runtime behavior

Companies are discovered from open markets rather than configured. See
[Coverage maintains itself](#coverage-maintains-itself).

Live Polymarket responses are fetched inside streamed server components when
possible. Requests have an eight-second timeout and are tried twice. Successful Gamma event
responses are cached in memory for 60 seconds and participant lookups for five
minutes. Failed requests are not cached. The cache resets with the server.

Rai records both Polymarket’s source-record update time and its own fetch time in
the observation. The daily job stores the combined estimate, its range, method
availability, and every contributing current-equivalent method input. Company
pages query up to 365 observations in an async server component, then load the
ECharts module only when chart data is present. After seven daily changes, the
history view reports annualized realized volatility using up to 30 daily
logarithmic changes. This measures movement in Rai’s estimate, not the risk of a
traded security. The chart can also rebase the company estimate, a leave-one-out
equal-weight Rai peer index, and QQQ to 100 over the latest week or all stored
history. The Rai Index is recalculated whenever a new daily run is stored. QQQ
uses raw daily closing prices from Alpha Vantage and carries the latest prior
close across non-trading days. The comparison begins with Rai’s own observations
and does not show earlier market history. Each company-method page also links to
its current public API response.

The QQQ integration uses Alpha Vantage’s documented
[`TIME_SERIES_DAILY`](https://www.alphavantage.co/documentation/#daily) endpoint.
One daily request is within the free API allowance. Alpha Vantage’s free license
is for personal, non-commercial use; review its
[terms](https://www.alphavantage.co/terms_of_service/) before commercializing
Rai or redistributing the underlying market data more broadly.

The database schema is in `src/server/db/schema.ts`; generated SQL migrations
are committed under `drizzle/`. Run `bun run db:generate` after schema changes
and `bun run db:migrate` to apply pending migrations.

## Quote selection and validation

For a binary “Yes” contract, Rai uses:

1. displayed best-bid/best-ask midpoint, when they are at most 10 percentage
   points apart;
2. last trade, moved inside the current bid and ask if needed;
3. Gamma outcome price.

The “Yes” value is found by outcome label, not array position. The fetch layer
also checks market titles, bid/ask ordering, deadlines, and the Nasdaq Private
Market terms of valuation targets. Markets that do not match are reported, never
guessed.

Wallet counts are diagnostic liquidity context only. They are not treated as
people and do not weight the fit.

## Polymarket attribution

Rai links every live observation to its Polymarket market and links each method
to Polymarket’s documentation and terms. Rai is independent and is not affiliated
with or endorsed by Polymarket.

- [Polymarket](https://polymarket.com)
- [API documentation](https://docs.polymarket.com/api-reference/introduction)
- [Terms of use](https://polymarket.com/tos)

## License

[MIT](LICENSE). Market data and third-party marks remain subject to their
owners’ terms.
