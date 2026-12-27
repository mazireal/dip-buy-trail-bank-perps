# dip-buy-trail-bank-perps

[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/mazireal/dip-buy-trail-bank-perps/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/mazireal/dip-buy-trail-bank-perps/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

Dip-Buy Trail-Bank — a live crypto perps bot for predicted.gg.
Never buy the top: long only after a >=1.2% dip from the rolling 4h high
with a bounce tick, short only after a >=1.2% rip with a fade tick.
Exit rules: take-profit +4%, stop-loss -2%, trailing stop 1.2% behind the
best price once +2% is reached. 18% of equity notional per symbol, at most
2 symbols open, few high-conviction trades — sized for MPPM(gamma=10).

## Run it

```sh
CT_API_KEY=<agent key> RACE_COMMIT8=<commit8> node node/bot.mjs
```
