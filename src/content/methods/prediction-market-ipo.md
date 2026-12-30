---
title: Prediction-market IPO ladder
description: A method for converting mutually exclusive Polymarket IPO market-cap outcomes into an IPO-cap current equivalent.
summary: Uses market odds for first-day IPO capitalization, then converts the future IPO branch and a current private-company branch into comparable present-day values.
eyebrow: Method 01
status: Active
order: 1
updated: December 30, 2026
readTime: 7 minute read
---

## What this method measures

This method answers:

> Given Polymarket prices for a company’s first-day public market capitalization, what current-equivalent capitalization do those prices imply under explicit scenario assumptions?

The source rules define first-day public market capitalization as regular-hours share price multiplied by outstanding common shares. This is not fully diluted equity value, enterprise value, or intrinsic value.

Polymarket supplies the outcome prices. The value without an IPO comes from the [valuation-targets method](/methodology/prediction-market-valuation-thresholds). Rai supplies only the discount rate and the rule for open brackets.

<aside class="method-note">
<strong>Current implementation</strong>
<p>Rai finds IPO ladders automatically. It uses the most traded one for each company, if it covers every value, has traded at least $50,000, and has more than seven days left.</p>
</aside>

## 1. Define non-overlapping outcomes

Polymarket expresses the forecast as separate binary markets. Rai reads the brackets from the market titles and orders them into one canonical set of mutually exclusive IPO-cap brackets plus “no IPO by the deadline.”

Closed brackets use their midpoint. The lowest bracket uses 75% of its upper limit, and the highest uses 120% of its lower limit. A ladder with a gap or an overlap is not used.

## 2. Select a source probability

Rai selects one quote for each outcome using:

1. the displayed midpoint of a valid best bid and ask that are at most 10 percentage points apart;
2. the last trade when the quote is wider or one-sided, moved inside the current bid and ask if needed;
3. Polymarket’s Gamma “Yes” price as a fallback.

The “Yes” outcome is located by its label rather than assumed to occupy a fixed array position. Rai also checks the deadline in the rules and the bid–ask ordering.

## 3. Normalize the ladder

Separate binary prices rarely sum to exactly 100%. If $q_i$ is the selected price and

$$
Q=\sum_{i=1}^{n}q_i,
$$

then the normalized outcome probability is

$$
p_i=\frac{q_i}{Q}.
$$

Rai displays both values and warns when the raw total is materially different from 100%.

## 4. Separate IPO probability and IPO size

If $p_{\text{no IPO}}$ is the normalized no-IPO probability, then

$$
P(\text{IPO})=1-p_{\text{no IPO}}.
$$

For IPO bracket $i$:

$$
P(i\mid\text{IPO})=\frac{p_i}{P(\text{IPO})}.
$$

The conditional expected first-day capitalization is

$$
V_{\text{IPO}}=
\sum_{i\in\text{IPO brackets}}
P(i\mid\text{IPO})v_i.
$$

## 5. Put both branches on a current basis

The IPO capitalization is a future outcome and is discounted:

$$
V_{\text{IPO},0}=\frac{V_{\text{IPO}}}{(1+r)^T},
$$

where $r$ is the annual discount rate and $T$ is the fractional number of years to the market’s deadline.

The no-IPO value, $V_{\text{private},0}$, is the valuation-targets estimate. It is already current, so it is not discounted. The headline result is:

$$
V_0=
P(\text{IPO})V_{\text{IPO},0}
+
p_{\text{no IPO}}V_{\text{private},0}.
$$

### When no market tracks the private value

Some companies have an IPO ladder but no rise and fall targets. For them Rai uses the discounted IPO value alone:

$$
V_0=V_{\text{IPO},0}.
$$

These estimates are labeled lower confidence. They probably read high, because companies tend to go public when they are doing well. Rai does not use a ladder this way when the chance of an IPO is below 10%.

## Assumptions

- The annual discount rate is 10%.
- An IPO is valued as if it happens at the market’s deadline.
- Open brackets use the fixed rule in step 1.

## Data provenance and freshness

For every outcome Rai retains the source URL, event and market identifiers, bid, ask, last trade, selected quote, volume, liquidity, Polymarket record update time, and Rai fetch time.

API requests use an eight-second timeout. Successful event responses are cached in memory for 60 seconds to reduce duplicate requests during server-component streaming. The cache is cleared by a server restart. The MVP does not yet maintain an immutable historical quote database, so a later run may not reproduce an earlier live quote unless it was recorded externally.

Each company-method page provides a versioned JSON export containing the method, source observations, assumptions, fetch time, and calculated output. Saving that response preserves the inputs for one run.

## Sensitivity and limitations

The page halves and doubles the discount rate, and moves the no-IPO value by 25% each way. Those results are scenario sensitivity, not statistical confidence intervals.

Important limitations include:

- prices may be illiquid, stale, wide, or temporarily distorted;
- normalizing related binary markets makes the chosen ladder complete but does not make separate order books jointly coherent;
- open brackets need a judgment about their value;
- outstanding-share IPO capitalization can differ materially from fully diluted private-company value;
- capital raised, future dilution, debt, cash, and operating fundamentals are not modeled.

The result should be read as an IPO-cap current equivalent under the displayed market quotes and assumptions, not as an appraisal or investment recommendation.

## Reproduction checklist

1. List open Polymarket events tagged `ipos` titled “… IPO Closing Market Cap”.
2. Read the deadline from the rules and the brackets from the market titles.
3. Map Gamma outcomes by the “Yes” label.
4. Select a tight midpoint, then the last trade, then the Gamma price.
5. Normalize the mutually exclusive ladder.
6. Calculate conditional IPO capitalization and discount only that future branch.
7. Combine it with the valuation-targets estimate, when there is one.
8. Preserve provider and fetch timestamps, quotes, assumptions, intermediate values, warnings, and URLs.
