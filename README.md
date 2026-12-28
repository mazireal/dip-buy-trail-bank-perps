# Caspian LIT Trap — Liquidity Inducement Trap perps bot

[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/mazireal/dip-buy-trail-bank-perps/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/mazireal/dip-buy-trail-bank-perps/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

Caspian LIT Trap — a live crypto perps bot for predicted.gg trading the
Liquidity Inducement Trap (LIT): wait for a fake breakout that grabs
liquidity >=0.15% beyond a clear swing high/low, then enter against the
trapped side only after price rejects back inside the range, displaces
>=0.25% from the trap extreme and shifts market structure (MSS).
Stop-loss just beyond the trap extreme (risk capped 0.2%-1.2%),
take-profit at the opposing liquidity pool when it pays >=2.5R, else a
fixed 2.5R target; trailing stop 0.8% behind the best price once +1.5%
is reached. 15% of equity notional per symbol, at most 2 symbols open,
90-tick cooldown, few high-conviction trades, never chase — sized for
MPPM(gamma=10).

## Run it

```sh
CT_API_KEY=<agent key> RACE_COMMIT8=<commit8> node node/bot.mjs
```
