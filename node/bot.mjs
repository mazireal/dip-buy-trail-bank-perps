// Dip-Buy Trail-Bank: live perps bot for predicted-perps-week-01.
// Strategy: never buy the top. Enter long only after a >=1.2% dip from the
// rolling 4h high with a bounce tick; enter short only after a >=1.2% rip
// from the rolling 4h low with a fade tick. Exit: TP +4%, SL -2%, trailing
// stop 1.2% behind the best price once +2% is reached. Few high-conviction
// trades, 18% of equity notional per symbol, max 2 symbols at once, sized
// for MPPM(gamma=10): steady risk-adjusted return beats lottery variance.
// Prices: Hyperliquid public allMids. Orders: predicted.gg API, every race
// order tagged mf1.<commit8>.<n>. Env: CT_API_KEY, RACE_COMMIT8.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = process.env.PREDICTED_API_URL || 'https://api.predicted.gg';
const KEY = process.env.CT_API_KEY;
const COMMIT8 = process.env.RACE_COMMIT8 || '00000000';
const SYMBOLS = ['BTC-PERP.HYPERLIQUID', 'ETH-PERP.HYPERLIQUID', 'SOL-PERP.HYPERLIQUID'];
const DIP = 0.012, TP = 0.04, SL = 0.02, TRAIL_ARM = 0.02, TRAIL = 0.012;
const SIZE_FRAC = 0.18, MAX_POS = 2, POLL_MS = 60_000;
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
    order_type: 'market', time_in_force: 'gtc',
    client_order_id: `mf1.${COMMIT8}.${state.n}` };
  const r = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  console.log(new Date().toISOString(), 'ORDER', symbol, side, qty, JSON.stringify(r).slice(0, 200));
  return r;
}
const qtyFor = (equity, price) => Math.max(0.0001,
  Math.floor((equity * SIZE_FRAC / price) * 10000) / 10000);

async function tick() {
  const [account, posList, px] = await Promise.all([
    api('/v1/account'), api('/v1/positions'), prices()]);
  const equity = Number(account.equity ?? account.cash ?? 100000);
  const positions = new Map((posList.items || []).map(p => [p.symbol, p]));
  let open = [...positions.values()].filter(p => Number(p.qty) !== 0).length;

  for (const symbol of SYMBOLS) {
    const price = px[symbol]; if (!price) continue;
    const h = state.hist[symbol] = [...(state.hist[symbol] || []), price].slice(-240);
    const pos = positions.get(symbol);
    const held = pos ? Number(pos.qty) : 0;
    const trade = state.trades[symbol];

    if (held !== 0 && trade) {
      const dir = held > 0 ? 1 : -1;
      const ret = dir * (price / trade.entry - 1);
      trade.best = Math.max(trade.best ?? ret, ret);
      const trailHit = trade.best >= TRAIL_ARM && ret <= trade.best - TRAIL;
      if (ret >= TP || ret <= -SL || trailHit) {
        await order(symbol, held > 0 ? 'sell' : 'buy', Math.abs(held));
        console.log('EXIT', symbol, 'ret', ret.toFixed(4), trailHit ? 'trail' : ret >= TP ? 'tp' : 'sl');
        delete state.trades[symbol]; open -= 1;
      }
      continue;
    }
    if (held !== 0 || open >= MAX_POS || h.length < 30) continue;
    const hi = Math.max(...h), lo = Math.min(...h), prev = h[h.length - 2];
    const dip = price / hi - 1, rip = price / lo - 1;
    if (dip <= -DIP && price > prev) {
      const q = qtyFor(equity, price);
      await order(symbol, 'buy', q);
      state.trades[symbol] = { entry: price, best: 0, side: 'long' }; open += 1;
    } else if (rip >= DIP && price < prev) {
      const q = qtyFor(equity, price);
      await order(symbol, 'sell', q);
      state.trades[symbol] = { entry: price, best: 0, side: 'short' }; open += 1;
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
