# 🏈 NFL Sportsbook

A lightweight web server that shows today's NFL game scores, team matchups, and
sportsbook spreads (spread, over/under, moneyline). Scores and live odds
auto-refresh every **45 seconds**, and you can track your own bets against two
sportsbooks.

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

## Project layout

```
server.js        HTTP server (static files + /api/games, /api/bets; 40s cache)
lib/nfl.js       ESPN fetch + normalization (scores, status, odds)
lib/bets.js      Bet storage (data/bets.json) + settlement logic
public/          index.html, app.js, style.css
```

## Notes

- Odds are provided by ESPN/DraftKings and are for informational/entertainment
  purposes only. No real-money wagering.
- The scoreboard reflects ESPN's current week window, so on game days it shows
  today's games plus the surrounding week's completed/upcoming games.
- Betting is only allowed on scheduled (not-yet-started) games.
