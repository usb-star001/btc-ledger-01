# BTC Ledger — Strategy

## Idea

Slow trend following, one asset at a time, with a drawdown guard. The score is
final BTC times (1 − worst drawdown), so a trade has to earn its drawdown:
few, patient trades in a confirmed slow trend, and a fast exit when the trend
breaks.

## Rules

- **Universe:** ETH, SOL, RAY, each quoted in BTC. One decision per candle
  line, causal only: every decision uses closes already delivered, never a
  future price.
- **Entry:** when an asset's close rises above its 192-candle simple moving
  average (48 hours of 15-minute candles) and the bot holds none of it, buy
  **33% of total holdings** — one third per asset, so all three can be held
  at once. The 192-candle average is slow on purpose: in the practice window
  the alts were flat against BTC for two and a half days and then surged in
  the last twelve hours, and the slow average only lets the bot in once the
  move is real.
- **Exit:** when the close falls **2% below** that same 192-SMA, sell the
  whole position. The 2% buffer keeps flat-market noise around the slow
  average from whipsawing the bot in and out; a real trend break still exits
  within a few candles. Re-entry is allowed: a fresh close above the SMA
  buys again.
- **Sizing:** a buy is only sent when its spend fits the BTC left after buys
  still waiting to fill. When less than 33% fits, the bot buys the largest
  whole percent that does (at least 20%), with a 1% headroom for another
  asset's order filling at the same step's open. Otherwise it holds.

## Why this shape

- Backtests on the practice window (exact integer replay of the harness
  engine: fill at next open, 0.3% fee): this bot scores **1.0641 BTC**
  (final 1.0853 BTC, worst drawdown 1.95%, 3 trades), matching the best
  published practice entry.
- Shorter averages and unbuffered exits whipsaw badly in the flat stretch
  (SMA-48 with an exit scores below 0.91; SMA-24 below 0.85). The 192
  average sits on a plateau: 192, 204 and 216 all score within 0.002 of
  each other, so the choice is not a tuned spike.
- The exit is what makes the bot survivable on unseen data. On a stress
  window built by mirroring the practice surge into a late crash, the same
  bot without an exit scores 0.78–0.85; with the 2%-below-SMA exit it
  scores 0.96. On the practice window the exit never fires, so it costs
  nothing there.
- 33% per asset (rather than 50% or 100%) is the diversified split: it held
  all three assets in the practice window, and it loses least in the crash
  stress (0.96 vs 0.94 for 50%).

## Implementation

`main.ts` (Node, no imports, no network, no clock, no randomness) reads
candle lines on stdin and answers one decision line each, in lockstep. It
tracks the BTC balance and each position's quantity in exact integers
(pBTC, 10^-12 units), settling pending orders when the asset's next line
arrives, and works out total holdings as BTC plus positions at their latest
closes before sizing a buy — the same arithmetic the replay uses, so an
order it sends is one it knows can fill.
