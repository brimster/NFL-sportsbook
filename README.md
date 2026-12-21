# 🏈 NFL Sportsbook

A lightweight web server that shows today's NFL game scores, team matchups, and
sportsbook spreads (spread, over/under, moneyline). Scores and live odds
auto-refresh every **45 seconds**. Track your own bets against two sportsbooks,
follow your bankroll, and export the full history to Excel.

## How it works

- **Scores & status** — [ESPN NFL scoreboard](https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard) (public, no API key).
- **Sportsbook odds** — [ESPN odds endpoint](https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/{id}/competitions/{id}/odds), which surfaces DraftKings pre-game and in-play ("Live Odds") lines.
- The Node server fetches and normalizes both, then serves JSON at `/api/games`.
- The browser polls `/api/games` every 45 seconds and re-renders. Live games are
  sorted to the top with a pulsing LIVE badge and quarter/clock.

## Bet tracking

Click any **scheduled** game card to open a bet slip. It walks you through:

1. **Sportsbook** — Kaiyun or 1xBet.
2. **Bet type** — Moneyline, Spread, Over, or Under (the current spread/total is shown).
3. **Pick** — the side for moneyline/spread bets (Over/Under has no side).
4. **Odds & amount** — odds default to the current "vegas" line (editable); the stake is entered manually.

Bets are stored server-side in `data/bets.json` and shown in the **My Bets**
panel with a running summary (wagered, open, won, lost, net). Open bets settle
automatically once their game goes final:

- **Moneyline** — pick's team wins.
- **Spread** — pick's team covers the stored line.
- **Over/Under** — the combined score vs. the stored total.

A win pays per American odds (e.g. `-110` on `$50` → `+$45.45`); a push refunds
the stake; a loss loses the stake. Open bets can be deleted from the panel.

## Bankroll

The **Bankroll** bar lets you enter an opening bankroll. It then tracks:

- **Opening** — your starting amount (editable).
- **Current** — opening + net profit/loss of every settled bet.
- **Settled P/L** — total profit/loss from completed bets.
- **In play** — stake still at risk on open bets.
- **Available** — current minus in-play.

As bets settle, the current bankroll updates automatically from their gains or
losses. The opening bankroll is stored in `data/bankroll.json`.

## Export to Excel

The **⬇ Export Excel** button downloads `nfl-bets-YYYY-MM-DD.xlsx`, formatted like
classic betting ledger (the same layout as a "Fun Money" style spreadsheet). It
is generated on the server with zero dependencies.

Bet columns:

| Purse | Sport | Bookie | Date | Bet | Risk | Odds | To Win | PL | Result | Gross | Profit |

- **Purse** — running bankroll at the time each bet was placed.
- **Bet** — the matchup, e.g. `Lions vs Vikings`.
- **Odds** — the pick with the American odds, e.g. `MIN -3.5 (-107)`.
- **To Win** — potential profit; **PL**/**Profit** — actual profit/loss once settled.
- **Result** — `Win` / `Loss` / `Push` / `Open`.
- **Gross** — total returned (stake + winnings, or the stake on a push).

A summary block to the right reports **Wins, Losses, Push, Win %, Opening
Bankroll, Current Bankroll, Total Risk, and Net Profit**.

## Run it

Requires **Node.js 18+** (uses the built-in `fetch` — zero npm dependencies).

```bash
npm start
# or
node server.js
```

Open http://localhost:3000

Set a custom port with `PORT=8080 npm start`.

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/games` | Normalized scores, status, and odds for the current week |
| GET | `/api/bets` | Tracked bets (auto-settled against final scores) |
| POST | `/api/bets` | Place a bet `{ gameId, sportsbook, type, pick, odds, amount }` |
| DELETE | `/api/bets/:id` | Remove a bet |
| DELETE | `/api/bets` | Purge all bets and reset the opening bankroll to $0 |
| GET | `/api/bankroll` | Bankroll summary (opening, current, settled P/L, in play, available) |
| POST | `/api/bankroll` | Set the opening bankroll `{ opening }` |
| GET | `/api/export` | Download the full history as an `.xlsx` workbook |

## Project layout

```
server.js        HTTP server (static files + API routes; 40s cache)
lib/nfl.js       ESPN fetch + normalization (scores, status, odds)
lib/bets.js      Bet storage + settlement + bankroll (data/*.json)
lib/export.js    Dependency-free .xlsx generator
public/          index.html, app.js, style.css
data/            Runtime storage (bets.json, bankroll.json + .bak backups) — git-ignored
```

## Notes

- Odds are provided by ESPN/DraftKings and are for informational/entertainment
  purposes only. No real-money wagering.
- The scoreboard reflects ESPN's current week window, so on game days it shows
  today's games plus the surrounding week's completed/upcoming games.
- Betting is only allowed on scheduled (not-yet-started) games.
- Use the **🗑 Purge history** button to delete every bet (open and settled)
  and reset the opening bankroll to zero.
- Bet and bankroll data live in `data/` on the server. Both open and settled
  bets, plus the bankroll, are persisted on every change (atomic writes with a
  `.bak` backup) and reloaded automatically when the app starts, so nothing is
  lost when the server is stopped or restarted.
