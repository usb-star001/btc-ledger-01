// BTC Ledger bot: slow SMA-192 trend following, equal thirds, buffered exit.
//
// Strategy (see STRATEGY.md for the full reasoning):
//   - One slow trend per asset (ETH, SOL, RAY quoted in BTC): when an asset's
//     close rises above its 192-candle simple moving average (48 hours of
//     15-minute candles) and the bot holds none of it, buy 33% of total
//     holdings — one third per asset, so all three can be held at once.
//   - Exit: when the close falls 2% below that same 192-SMA, sell the whole
//     position. The 2% buffer keeps flat-market noise around the slow average
//     from whipsawing the bot in and out; a real trend break still exits
//     within a few candles, capping the drawdown the score is charged for.
//   - No other trading. Re-entry is allowed: after an exit, a fresh close
//     above the SMA buys again.
//
// Causality: every decision uses only candles already delivered on stdin.
// No network, no clock, no randomness: the same input lines always give the
// same output lines.
//
// Balance tracking: the bot mirrors the replay's ledger exactly, so it never
// sends an order it knows cannot fill. It tracks the BTC balance and each
// position's quantity in integers (pBTC, 10^-12 units), updating them when a
// pending order fills at the next candle's open, and it works out total
// holdings E = BTC + positions at their latest closes before sizing a buy.
// A buy is only sent when its spend fits the BTC left after buys still
// waiting to fill; when less than 33% fits, it buys the largest whole percent
// that does (at least 20%), otherwise it holds.
//
// The protocol (agent-fun/btc-ledger/v1): one JSON object per line in, one
// decision line out, in lockstep; {"action":"hold"} or
// {"action":"buy"|"sell","pct":N} with N a whole number from 20 to 100.
// Prices are decimal integer strings in pBTC per whole unit. Lines are split
// on "\n" alone; an unreadable line is answered with a hold so the bot stays
// in lockstep whatever comes.

const STEP_MS = 15 * 60_000;
const SMA_N = 192;
const BUY_PCT = 33;
const MIN_PCT = 20;
const EXIT_NUM = 98n; // exit when close < SMA * 98 / 100
const EXIT_DEN = 100n;
const START_PBTC = 1_000_000_000_000n; // 1 BTC in pBTC
const QTY_PER_UNIT = 1_000_000_000_000n;
const FEE_NUM = 9970n; // a trade keeps 99.7% after the 0.3% fee
const FEE_DEN = 10_000n;
const HOLD = { action: 'hold' } as const;

/** What a pending order will settle as, once the asset's next line arrives. */
interface Pending {
  side: 'buy' | 'sell';
  t: number;
  /** A buy's spend in pBTC, or a sell's quantity in 10^-12 units. */
  amount: bigint;
}

/** One asset's view: its closes, latest close, position, pending order. */
interface AssetView {
  closes: bigint[];
  latest: bigint;
  qty: bigint;
  pending: Pending | null;
}

const views = new Map<string, AssetView>();
let btc = START_PBTC;

/** floor(qty * price / 10^12): the pBTC value of a quantity at a price. */
function value(qty: bigint, price: bigint): bigint {
  return (qty * price) / QTY_PER_UNIT;
}

/** What remains of x after the 0.3% fee. */
function afterFee(x: bigint): bigint {
  return (x * FEE_NUM) / FEE_DEN;
}

/** Total holdings E: the BTC balance plus every position at its latest close. */
function totalHoldings(): bigint {
  let e = btc;
  for (const v of views.values()) {
    if (v.qty > 0n) e += value(v.qty, v.latest);
  }
  return e;
}

/** BTC already spoken for by buys still waiting to fill. */
function waitingBuys(): bigint {
  let s = 0n;
  for (const v of views.values()) {
    if (v.pending !== null && v.pending.side === 'buy') s += v.pending.amount;
  }
  return s;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the
 * replay: not JSON, a price that is not a U64 decimal of at most 20 digits)
 * is answered hold, so the bot stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { closes: [], latest: 0n, qty: 0n, pending: null }));
  const o = BigInt(open);
  const k = BigInt(close);
  const now = t as number;

  // Settle the order decided on this asset's previous line: it filled at
  // this candle's open when this is the very next step; when this line is
  // later, the asset had no candle at the next step and the order was
  // rejected, so nothing changed.
  if (v.pending !== null) {
    const p = v.pending;
    v.pending = null;
    if (now === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * QTY_PER_UNIT) / o;
        if (q > 0n) {
          btc -= p.amount;
          v.qty += q;
        }
      } else {
        btc += afterFee(value(p.amount, o));
        v.qty -= p.amount;
      }
    }
  }

  v.latest = k;
  v.closes.push(k);
  if (v.closes.length < SMA_N) return HOLD;

  let sma = 0n;
  for (let i = v.closes.length - SMA_N; i < v.closes.length; i++) sma += v.closes[i] as bigint;
  sma /= BigInt(SMA_N);

  if (v.qty === 0n && v.pending === null && k > sma) {
    // Buy one third of total holdings, or the largest whole percent that
    // fits the BTC left after buys still waiting to fill (at least 20%).
    // The 1% headroom covers the fill of another asset's order still
    // waiting at this step's open, whose price this line does not show yet.
    const e = totalHoldings();
    const afford = ((((btc - waitingBuys()) * 99n) / 100n) * 100n) / e;
    const pct = afford < BigInt(BUY_PCT) ? afford : BigInt(BUY_PCT);
    if (pct >= BigInt(MIN_PCT)) {
      const spend = (e * pct) / 100n;
      v.pending = { side: 'buy', t: now, amount: spend };
      return { action: 'buy', pct: Number(pct) };
    }
    return HOLD;
  }
  if (v.qty > 0n && v.pending === null && k < (sma * EXIT_NUM) / EXIT_DEN) {
    v.pending = { side: 'sell', t: now, amount: v.qty };
    return { action: 'sell', pct: 100 };
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
