---
title: GPU rental prices
description: A method for turning the odds that a chip’s average rental price ends a month above a set of levels into an expected price and a likely range.
summary: Finds the price that a chip’s monthly average is as likely to be above as below, and the range around it.
eyebrow: Method 05
status: Active
order: 5
updated: December 31, 2026
readTime: 3 minute read
---

## What this method measures

This method answers:

> Given the chance that a chip’s average rental price in a month is above each of several levels, which price is it as likely to be above as below?

That is the middle of the market’s forecast. It is an average for the whole month, not the price on a given day, and it is not a quote from a cloud provider.

## 1. Find the markets

Rai reads every Polymarket event tagged `ornn` that asks for the average rental price of a chip in a month. New chips and months are picked up on their own. If the title matches but the rules have changed, the event is left out and reported.

The markets settle on the [Ornn Compute Price Index](https://data.ornn.com), in US dollars for one GPU for one hour. The month’s price is the average of its daily values.

## 2. Select a chance for each price

Rai uses the bid–ask midpoint when the two are at most 10 percentage points apart. Otherwise it uses the last trade, moved inside the current bid and ask if needed, then Polymarket’s Gamma “Yes” price. A settled market counts as 0% or 100%.

## 3. Make the chances consistent

An average above \$8 is also above \$7, so a higher price can never be more likely. When thin markets price it that way, Rai averages the neighboring chances that conflict, which is the smallest change that puts them in order.

## 4. Read off the prices

The chance is 100% at a price of zero and is taken to fall in a straight line between levels. If the chance passes $p$ between prices $x_0$ and $x_1$, with chances $q_0$ and $q_1$, then

$$
x(p) = x_0 + \frac{q_0 - p}{q_0 - q_1}\,(x_1 - x_0).
$$

The expected price is $x(0.5)$. The likely range runs from $x(0.75)$ to $x(0.25)$, so the market gives the average an even chance of landing inside it.

For example, with a 60% chance above \$7 and 40% above \$8, the expected price is halfway between them, at \$7.50.

## 5. Join the months

Each month is estimated on its own, and the chart joins them with straight lines. A month that has ended stays on the chart for a year. Rai does not estimate past the last month with a market.

## Limitations

- Far months trade less, so a single trade can move them more.
- The expected price is the middle, not the average, of what may happen. A small chance of a very high price barely moves it.
- The months are priced separately, so a small step between two of them may only be noise.
- The index is one company’s measure. What a customer pays depends on the provider, the contract, and the size of the order.
