# 🏈 NFL Sportsbook

A lightweight web server that shows today's NFL game scores, team matchups, and
sportsbook spreads (spread, over/under, moneyline). Scores and live odds
auto-refresh every **45 seconds**.

## How it works

- **Scores & status** — [ESPN NFL scoreboard](https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard) (public, no API key).
- **Sportsbook odds** — [ESPN odds endpoint](https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/{id}/competitions/{id}/odds), which surfaces DraftKings pre-game and in-play ("Live Odds") lines.
- The Node server fetches and normalizes both, then serves JSON at `/api/games`.
- The browser polls `/api/games` every 45 seconds and re-renders. Live games are
  sorted to the top with a pulsing LIVE badge and quarter/clock.

## Run it

Requires **Node.js 18+** (uses the built-in `fetch` — zero npm dependencies).

```bash
npm start
# or
node server.js
```

Open http://localhost:3000

Set a custom port with `PORT=8080 npm start`.

## Project layout

```
server.js        HTTP server (static files + /api/games, 40s cache)
lib/nfl.js       ESPN fetch + normalization (scores, status, odds)
public/          index.html, app.js, style.css
```

## Notes

- Odds are provided by ESPN/DraftKings and are for informational/entertainment
  purposes only. No real-money wagering.
- The scoreboard reflects ESPN's current week window, so on game days it shows
  today's games plus the surrounding week's completed/upcoming games.
