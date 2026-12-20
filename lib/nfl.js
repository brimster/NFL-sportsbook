// lib/nfl.js
// Fetches and normalizes NFL data from ESPN's public endpoints (no API key).
// - Scoreboard: games, teams, scores, live status, clock
// - Odds:      sportsbook spreads, over/under, moneylines (DraftKings via ESPN)

const SCOREBOARD_URL =
  'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';

const ODDS_URL = (eventId, competitionId) =>
  `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${eventId}/competitions/${competitionId}/odds`;

const HEADERS = {
  'user-agent': 'NFL-sportsbook/1.0',
  accept: 'application/json',
};

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
  }
  return res.json();
}

function stateOf(statusType) {
  const state = statusType?.state;
  if (state === 'in') return 'live';
  if (state === 'post') return 'final';
  return 'scheduled';
}

function formatKickoff(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return 'TBD';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(d);
}

function buildStatus(event, comp) {
  const st = event.status?.type || {};
  const state = stateOf(st);
  const period = event.status?.period ?? comp.status?.period ?? 0;
  const clock = event.status?.displayClock || comp.status?.displayClock || '';
  let statusText;
  if (state === 'live') {
    statusText = st.detail || (clock ? `${clock} - Q${period}` : 'Live');
  } else if (state === 'final') {
    statusText = period > 4 ? 'Final/OT' : 'Final';
  } else {
    statusText = formatKickoff(event.date);
  }
  return { state, period, clock, detail: st.detail || null, statusText };
}

function buildTeam(comp) {
  const t = comp.team || {};
  const overall = (comp.records || []).find((r) => r.name === 'overall') || null;
  const raw = comp.score;
  const score = raw === undefined || raw === null || raw === '' ? null : Number(raw);
  return {
    abbr: t.abbreviation || '',
    displayName: t.displayName || '',
    shortName: t.shortDisplayName || t.name || '',
    score: score === null || Number.isNaN(score) ? null : score,
    linescores: Array.isArray(comp.linescores)
      ? comp.linescores.map((l) => ({
          period: l.period,
          value: l.value,
          displayValue: l.displayValue,
        }))
      : [],
    logo: t.logo || '',
    color: t.color ? `#${t.color}` : '',
    record: overall?.summary || null,
    homeAway: comp.homeAway || null,
  };
}

// The odds endpoint can return two DraftKings entries for a game:
//   "Draft Kings" (pre-game) and "Draft Kings - Live Odds" (in-play).
function buildOdds(items, state, homeAbbr, awayAbbr) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const isLive = (it) => /live/i.test(it.provider?.name || '');
  const live = items.find(isLive);
  const pre = items.find((it) => !isLive(it)) || items[0];
  const primary = state === 'live' && live ? live : pre;

  const away = primary.awayTeamOdds || {};
  const home = primary.homeTeamOdds || {};
  const favoriteSide = away.favorite ? 'away' : home.favorite ? 'home' : null;
  const overUnder = primary.overUnder ?? pre.overUnder ?? null;

  return {
    provider: primary.provider?.name || null,
    details: primary.details || null,
    spread: primary.spread ?? null,
    overUnder,
    favorite: favoriteSide === 'away' ? awayAbbr : favoriteSide === 'home' ? homeAbbr : null,
    underdog: favoriteSide === 'away' ? homeAbbr : favoriteSide === 'home' ? awayAbbr : null,
    favoriteSide,
    moneyline: {
      home: home.moneyLine ?? null,
      away: away.moneyLine ?? null,
    },
  };
}

async function buildGame(event) {
  const comp = event.competitions?.[0] || {};
  const status = buildStatus(event, comp);
  const competitors = comp.competitors || [];
  const home = competitors.find((c) => c.homeAway === 'home');
  const away = competitors.find((c) => c.homeAway === 'away');
  const homeTeam = home ? buildTeam(home) : null;
  const awayTeam = away ? buildTeam(away) : null;

  let odds = null;
  try {
    const eventId = event.id;
    const compId = comp.id || eventId;
    const oddsData = await fetchJson(ODDS_URL(eventId, compId));
    const items = Array.isArray(oddsData?.items)
      ? oddsData.items
      : Array.isArray(oddsData)
        ? oddsData
        : [];
    odds = buildOdds(items, status.state, homeTeam?.abbr, awayTeam?.abbr);
  } catch {
    odds = null;
  }

  return {
    id: String(event.id),
    name: event.name || event.shortName || '',
    shortName: event.shortName || '',
    date: event.date || null,
    status,
    venue: comp.venue?.fullName || null,
    broadcast: (comp.broadcasts || [])
      .flatMap((b) => b.names || [])
      .join(', ') || null,
    home: homeTeam,
    away: awayTeam,
    odds,
  };
}

function sortGames(games) {
  const order = { live: 0, scheduled: 1, final: 2 };
  return games.slice().sort((a, b) => {
    const oa = order[a.status.state] ?? 9;
    const ob = order[b.status.state] ?? 9;
    if (oa !== ob) return oa - ob;
    const da = new Date(a.date || 0).getTime();
    const db = new Date(b.date || 0).getTime();
    if (a.status.state === 'final') return db - da; // newest finals first
    return da - db; // live & upcoming in kickoff order
  });
}

export async function getGames() {
  const sb = await fetchJson(SCOREBOARD_URL);
  const events = Array.isArray(sb.events) ? sb.events : [];
  const games = await Promise.all(events.map(buildGame));
  return {
    updated: new Date().toISOString(),
    week: sb.week?.number ?? null,
    season: sb.season?.year ?? null,
    games: sortGames(games),
  };
}
