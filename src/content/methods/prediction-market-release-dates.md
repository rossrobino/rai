---
title: AI model release dates
description: A method for turning the odds that an AI model is released by a set of deadlines into an expected release date and a likely window.
summary: Finds the date by which the market gives a new model an even chance of being out, and the window around it.
eyebrow: Method 04
status: Active
order: 4
updated: December 31, 2026
readTime: 3 minute read
---

## What this method measures

This method answers:

> Given the chance that a model is public by each of several deadlines, on what date does that chance reach 50%?

The model is as likely to arrive before that date as after it. It is the middle of the market’s forecast, not a date any lab has announced.

## 1. Find the markets

Rai reads every open Polymarket event tagged `ai-releases` that asks whether a model will be released by a deadline, for the labs it follows. New markets are picked up on their own. Events about benchmark scores, features, and model names are left out.

A “+” in a name, as in “5.3+”, means that version or any higher one counts. The Polymarket rules linked from each model define what counts as a release.

## 2. Select a chance for each deadline

Rai uses the bid–ask midpoint when the two are at most 10 percentage points apart. Otherwise it uses the last trade, moved inside the current bid and ask if needed, then Polymarket’s Gamma “Yes” price. A model with a wider quote is marked with an asterisk, because its date is less reliable.

New markets open with a quote of about 2% to 98%, whose midpoint looks like an even chance but is nobody’s forecast. A deadline that has never traded is left out until its quote is at most 25 points wide.

## 3. Make the chances consistent

A model released by January is also released by February, so a later deadline can never be less likely. Thin markets sometimes price it that way. When they do, Rai averages the neighboring chances that conflict, which is the smallest change that puts them in order.

## 4. Read off the dates

The chance is taken to be zero today and to rise in a straight line between deadlines. If the chance passes $p$ between deadlines $t_0$ and $t_1$, with chances $q_0$ and $q_1$, then

$$
t(p) = t_0 + \frac{p - q_0}{q_1 - q_0}\,(t_1 - t_0).
$$

The expected date is $t(0.5)$. The likely window runs from $t(0.25)$ to $t(0.75)$, so the market gives the model an even chance of arriving inside it.

For example, with a 30% chance by January 31 and 70% by February 28, the chance reaches 50% halfway between them, on February 14.

## 5. Stop at the last deadline

When the last deadline is still below 50%, no market says when the model will arrive. Rai shows “After” that deadline, and lists the model under “No date yet”, instead of guessing.

## Products

The same method gives dates for products, such as Tesla’s Optimus or the next iPhone, from open events that ask when a product will be released, delivered, or shipped. Each market’s rules decide what counts. For Optimus, people must be able to buy or preorder one with a payment, so a demo is not enough. Products are not part of the accuracy scores yet.

## IPO dates

Rai uses the same method for when a private company may go public, with two differences. It joins a company’s own “IPO by” event to the list of companies that may go public before a year, which adds one more deadline. And a company with a single deadline gets its odds but no date, because one chance a year away says little about the day.

IPO quotes wider than 25 percentage points are left out. Some of these markets have barely traded.

## Limitations

- In 2026, models shipped later than these odds implied. Rai shows the market’s view without correcting for that. The [accuracy page](/releases/accuracy) compares past forecasts with what happened.

- Many of these markets are small, so a single trade can move a date.
- Releases often cluster around events, so the true chance does not rise in a straight line.
- With few deadlines, the date depends heavily on that straight line.
- A model that is renamed or skipped may never meet a market’s rules.
