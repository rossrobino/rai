---
title: Prediction-market valuation targets
description: A method for estimating a company’s current valuation from Polymarket contracts on how far it may rise or fall.
summary: Finds the current value that best explains the market’s odds of a valuation rising or falling to set levels before a deadline.
eyebrow: Method 02
status: Experimental
order: 2
updated: December 30, 2026
readTime: 4 minute read
---

## What this method measures

This method answers:

> Given the odds that a company’s valuation will rise or fall to several levels by a deadline, what is it most likely worth **today**?

Each contract resolves “Yes” if the valuation reported by Nasdaq Private Market (NPM) touches its target at any time before its deadline. After a listing, public market value counts instead.

<aside class="method-note">
<strong>Changed on December 31, 2026</strong>
<p>Earlier estimates used only “how high” contracts ending in 2026, with an assumed floor, upper tail, and growth rate. They could not follow a fall in value. Estimates before and after the change are not directly comparable.</p>
</aside>

## 1. Select the open targets

Rai finds these markets automatically and uses every open deadline for a company together. It checks that the rules name Nasdaq Private Market and a deadline, and leaves out markets in their last seven days. Closed targets were already reached and are left out too.

For each target Rai uses the bid–ask midpoint when the two are at most 10 percentage points apart. Otherwise it uses the last trade, moved inside the current bid and ask if needed, then Polymarket’s Gamma “Yes” price.

## 2. Bound the current value

A target that is still open has not been touched since the market began. The current value $V$ must therefore lie between the nearest open target below, $L$, and the nearest one above, $U$:

$$
L < V < U.
$$

The method is unavailable if either side has no open target.

## 3. Model the chance of touching a target

If the logarithm of the value follows a random walk without drift, the chance of touching target $K$ before the deadline is

$$
P(K \mid V, s) = 2\,\Phi\!\left(-\frac{\lvert\ln(K/V)\rvert}{s}\right),
$$

where $\Phi$ is the standard normal distribution function and $s$ is the size of the expected movement by the deadline. Each deadline has its own movement size, because a value moves further in more time. Rises and falls also have separate sizes, because markets often expect one to be larger than the other.

## 4. Score every possible value

Rai scores evenly spaced values between $L$ and $U$, on a logarithmic scale, against the quotes $q_i$:

$$
w(V) = \prod_{\text{deadline, side}} \sum_{s} \exp\!\left(-\frac{1}{2}\sum_{i}\left(\frac{P(K_i \mid V, s)-q_i}{h_i}\right)^2\right).
$$

Here $h_i$ is half the bid–ask spread, with a minimum of 5 percentage points, so a wide quote counts for less.

The estimate is the weighted average of those values:

$$
\hat V = \frac{\sum_V w(V)\,V}{\sum_V w(V)}.
$$

Rai also shows the range that holds the middle 80% of the weight. It describes how well the quotes pin down the value within this model. It is not a confidence interval.

## Limitations

- Many of these markets are new and thinly traded, so a small trade can move the estimate.
- The random-walk model ignores sudden jumps, such as a new funding round.
- When the nearest targets are far apart, the estimate leans toward the middle of the gap.
- NPM’s reported valuation can differ from a funding-round or IPO valuation.
- Contracts may share traders, information, and errors.
- The method does not use revenue, margins, dilution, or financing terms.

## Data provenance

For every contract Rai retains the source question and URL, bid, ask, last trade, selected quote, volume, liquidity, Polymarket’s update time, and Rai’s fetch time. Wallet counts are shown as context only. Each company-method page links to a JSON export with these observations and the calculated output.

## Reproduction checklist

1. List open Polymarket events tagged `privates` titled “Will … valuation hit …”.
2. Read the deadline from the rules, and check that they name Nasdaq Private Market.
3. Keep open markets titled with a rise or fall target.
4. Select a tight midpoint, then the last trade, then the Gamma “Yes” price.
5. Score 61 values between the nearest targets, using 48 movement sizes from 0.02 to 3 for each deadline and side.
6. Report the weighted average and the middle 80% of the weight.
