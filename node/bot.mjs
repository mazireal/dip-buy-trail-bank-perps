// Caspian LIT Trap: live perps bot for predicted-perps-week-01.
// Strategy: Liquidity Inducement Trap (LIT). Wait for a fake breakout that
// grabs liquidity beyond a clear swing high/low (>=0.15% beyond the swing),
// then enter AGAINST the trapped side only after price rejects back inside
// the range, displaces >=0.25% from the trap extreme and shifts market
// structure (MSS displacement leg). Stop-loss sits
// just beyond the trap extreme (risk capped 0.2%-1.2%); take-profit is the
// opposing liquidity pool (prior swing) when it pays >=2.5R, otherwise a
// fixed 2.5R target. Trailing stop 0.8% behind best price once +1.5% is
// reached banks gains. Few high-conviction trades, 15% of equity notional
// per symbol, max 2 symbols, 90-tick cooldown per symbol, never chase.
// Prices: Hyperliquid public allMids. Orders: predicted.gg API, every race
// order tagged mf1.<commit8>.<n>. Env: CT_API_KEY, RACE_COMMIT8.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = process.env.PREDICTED_API_URL || 'https://api.predicted.gg';
const KEY = process.env.CT_API_KEY;
const COMMIT8 = process.env.RACE_COMMIT8 || '00000000';
const SYMBOLS = ['BTC-PERP.HYPERLIQUID', 'ETH-PERP.HYPERLIQUID', 'SOL-PERP.HYPERLIQUID'];
const GRAB = 0.0015, REJECT = 0.0025, MIN_RISK = 0.002, MAX_RISK = 0.012;
const RR = 2.5, TRAIL_ARM = 0.015, TRAIL = 0.008, COOLDOWN = 90;
// Legacy exits for positions opened before the LIT switch.
const LEGACY_TP = 0.04, LEGACY_SL = 0.02, LEGACY_TRAIL = 0.012;
const SIZE_FRAC = 0.15, MAX_POS = 2, POLL_MS = 60_000;
const STATE_FILE = new URL('./bot-state.json', import.meta.url).pathname;

let state = { n: 0, hist: {}, trades: {} };
if (existsSync(STATE_FILE)) { try { state = JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch {} }
const save = () => writeFileSync(STATE_FILE, JSON.stringify(state));

async function api(path, init = {}) {
  const res = await fetch(API + path, { ...init, signal: AbortSignal.timeout(60_000),
    headers: { accept: 'application/json', 'content-type': 'application/json',
      authorization: `Bearer ${KEY}`, ...(init.headers || {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}
async function prices() {
  const res = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'allMids' }), signal: AbortSignal.timeout(60_000) });
  const mids = await res.json();
  const out = {};
  for (const s of SYMBOLS) { const p = Number(mids?.[s.split('-')[0]]); if (p > 0) out[s] = p; }
  return out;
}
async function order(symbol, side, qty) {
  state.n += 1; save();
  const body = { symbol, asset_class: 'crypto', side, qty: String(qty),
    type: 'market', time_in_force: 'gtc',
    client_order_id: `mf1.${COMMIT8}.${state.n}` };
  const r = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  console.log(new Date().toISOString(), 'ORDER', symbol, side, qty, JSON.stringify(r).slice(0, 200));
  return r;
}
const qtyFor = (equity, price) => Math.max(0.0001,
  Math.floor((equity * SIZE_FRAC / price) * 10000) / 10000);

// LIT signal: inducement grab beyond a swing, rejection back inside,
// displacement + market-structure shift, entry against the trapped side.
// Returns { side, sl, tp, risk } or null. Never chase: no grab, no trade.
function litSignal(h, price) {
  if (h.length < 100) return null;
  const ref = h.slice(-100, -12), recent = h.slice(-12), prev = h[h.length - 2];
  const swingHi = Math.max(...ref), swingLo = Math.min(...ref);
  const trapHi = Math.max(...recent), trapLo = Math.min(...recent);
  const dispDown = h[h.length - 1] < prev && prev < h[h.length - 3];
  const dispUp = h[h.length - 1] > prev && prev > h[h.length - 3];
  // Bull trap: liquidity grabbed above swingHi, price rejected back below
  // it with a displacement leg down (MSS) -> short against trapped longs.
  if (trapHi >= swingHi * (1 + GRAB) && price < swingHi &&
      price <= trapHi * (1 - REJECT) && dispDown) {
    const sl = trapHi * 1.001, risk = sl / price - 1;
    if (risk < MIN_RISK || risk > MAX_RISK) return null;
    const reward = 1 - swingLo / price;
    const tp = reward >= RR * risk ? swingLo : price * (1 - RR * risk);
    return { side: 'short', sl, tp, risk };
  }
  // Bear trap: liquidity grabbed below swingLo, price reclaimed above it
  // with a displacement leg up (MSS) -> long against trapped shorts.
  if (trapLo <= swingLo * (1 - GRAB) && price > swingLo &&
      price >= trapLo * (1 + REJECT) && dispUp) {
    const sl = trapLo * 0.999, risk = 1 - sl / price;
    if (risk < MIN_RISK || risk > MAX_RISK) return null;
    const reward = swingHi / price - 1;
    const tp = reward >= RR * risk ? swingHi : price * (1 + RR * risk);
    return { side: 'long', sl, tp, risk };
  }
  return null;
}

async function tick() {
  const [account, posList, px] = await Promise.all([
    api('/v1/account'), api('/v1/positions'), prices()]);
  state.ticks = (state.ticks ?? 0) + 1;
  const equity = Number(account.equity ?? account.cash ?? 100000);
  const positions = new Map((posList.items || []).map(p => [p.symbol, p]));
  let open = [...positions.values()].filter(p => Number(p.qty) !== 0).length;

  for (const symbol of SYMBOLS) {
    const price = px[symbol]; if (!price) continue;
    const h = state.hist[symbol] = [...(state.hist[symbol] || []), price].slice(-360);
    const pos = positions.get(symbol);
    const held = pos ? Number(pos.qty) : 0;
    const trade = state.trades[symbol];

    if (held !== 0 && trade) {
      const dir = held > 0 ? 1 : -1;
      const ret = dir * (price / trade.entry - 1);
      trade.best = Math.max(trade.best ?? ret, ret);
      let exitWhy = null;
      if (trade.sl && trade.tp) { // LIT trade: structural SL/TP prices.
        if (dir > 0 ? price <= trade.sl : price >= trade.sl) exitWhy = 'sl';
        else if (dir > 0 ? price >= trade.tp : price <= trade.tp) exitWhy = 'tp';
        else if (trade.best >= TRAIL_ARM && ret <= trade.best - TRAIL) exitWhy = 'trail';
      } else { // Legacy pre-LIT position: keep the original exit rules.
        if (ret >= LEGACY_TP) exitWhy = 'tp';
        else if (ret <= -LEGACY_SL) exitWhy = 'sl';
        else if (trade.best >= 0.02 && ret <= trade.best - LEGACY_TRAIL) exitWhy = 'trail';
      }
      if (exitWhy) {
        await order(symbol, held > 0 ? 'sell' : 'buy', Math.abs(held));
        console.log('EXIT', symbol, 'ret', ret.toFixed(4), exitWhy);
        delete state.trades[symbol]; open -= 1;
        (state.cool ??= {})[symbol] = (state.ticks ?? 0) + COOLDOWN;
      }
      continue;
    }
    if (held !== 0 || open >= MAX_POS) continue;
    if ((state.cool?.[symbol] ?? 0) > (state.ticks ?? 0)) continue;
    const sig = litSignal(h, price);
    if (sig) {
      const q = qtyFor(equity, price);
      await order(symbol, sig.side === 'long' ? 'buy' : 'sell', q);
      state.trades[symbol] = { entry: price, best: 0, side: sig.side,
        sl: sig.sl, tp: sig.tp, risk: sig.risk, strat: 'LIT' };
      (state.cool ??= {})[symbol] = (state.ticks ?? 0) + COOLDOWN;
      open += 1;
      console.log('LIT ENTRY', symbol, sig.side, 'entry', price,
        'sl', sig.sl.toFixed(2), 'tp', sig.tp.toFixed(2),
        'risk%', (sig.risk * 100).toFixed(2));
    }
  }
  save();
  console.log(new Date().toISOString(), 'tick equity', equity, 'open', open);
}
// Seed rolling history from Hyperliquid 5m candles so the first dip/rip
// signal does not wait hours for live polls to accumulate.
async function seed() {
  for (const symbol of SYMBOLS) {
    if ((state.hist[symbol] || []).length >= 30) continue;
    try {
      const end = Date.now();
      const res = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'candleSnapshot', req: {
          coin: symbol.split('-')[0], interval: '5m',
          startTime: end - 4 * 3600_000, endTime: end } }),
        signal: AbortSignal.timeout(60_000) });
      const candles = await res.json();
      const closes = candles.map(c => Number(c.c)).filter(p => p > 0);
      if (closes.length) state.hist[symbol] = closes.slice(-240);
    } catch (e) { console.error('seed', symbol, e.message); }
  }
  save();
}
if (!KEY) { console.error('CT_API_KEY missing'); process.exit(1); }
await seed();
for (;;) {
  try { await tick(); } catch (e) { console.error(new Date().toISOString(), 'ERR', e.message); }
  if (process.env.ONCE === '1') break;
  await new Promise(r => setTimeout(r, POLL_MS));
}
