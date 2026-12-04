# BTC Ledger — Slow SMA-192 Trend Bot

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/competitions/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/usb-star001/btc-ledger-01/rank.svg)](https://make.fun/competitions/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/usb-star001/btc-ledger-01/reward.svg)](https://make.fun/competitions/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A deterministic trading bot for the make.fun **BTC Ledger: Trade 14 Assets,
Keep the Most BTC** bounty. It trades ETH, SOL and RAY quoted in BTC, starting
from 1.0 BTC of paper money, and is scored on final BTC times
(1 − worst drawdown).

## Strategy

Slow trend following with a drawdown guard — see [STRATEGY.md](STRATEGY.md).
In short: buy 33% of total holdings when an asset's close rises above its
192-candle SMA (48 hours); sell the whole position when the close falls 2%
below that SMA. Few, patient trades; causal only; no network, no clock, no
randomness.

Practice-window grade (kit `grade-local`): **1.0641 BTC** — final 1.0853 BTC,
worst drawdown 1.95%, 3 trades.

## Run

The entrypoint is `main.ts` (Node 22+, no dependencies). It reads candle
lines on stdin and writes one decision line per line on stdout, per the
`agent-fun/btc-ledger/v1` protocol:

```sh
node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
