/* NFL Sportsbook client */
const REFRESH_MS = 45_000;
let countdown = REFRESH_MS / 1000;
let firstLoad = true;

const $games = document.getElementById('games');
const $updated = document.getElementById('updated');
const $countdown = document.getElementById('countdown');
const $dateLine = document.getElementById('date-line');

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtScore(score) {
  return score === null || score === undefined ? '–' : String(score);
}

function fmtMoneyLine(ml) {
  if (ml === null || ml === undefined) return '–';
  return ml > 0 ? `+${ml}` : String(ml);
}

function teamBlock(team, side) {
  if (!team) return '';
  const score = fmtScore(team.score);
  const record = team.record ? `<span class="record">${escapeHtml(team.record)}</span>` : '';
  const colorBar = team.color ? `<span class="team-color" style="background:${escapeHtml(team.color)}"></span>` : '';
  return `
    <div class="team ${side}">
      ${team.logo ? `<img class="logo" src="${escapeHtml(team.logo)}" alt="${escapeHtml(team.abbr)} logo" loading="lazy" onerror="this.remove()">` : `<span class="logo-fallback">${escapeHtml(team.abbr)}</span>`}
      <div class="team-meta">
        <span class="team-name">${escapeHtml(team.displayName || team.shortName)}${colorBar}</span>
        ${record}
      </div>
      <span class="score">${score}</span>
    </div>`;
}

function statusBadge(status) {
  if (status.state === 'live') {
    return `<span class="badge live"><span class="dot"></span>LIVE · ${escapeHtml(status.statusText)}</span>`;
  }
  if (status.state === 'final') {
    return `<span class="badge final">${escapeHtml(status.statusText)}</span>`;
  }
  return `<span class="badge scheduled">${escapeHtml(status.statusText)}</span>`;
}

function oddsLine(odds) {
  if (!odds) {
    return `<div class="odds empty">Spread: n/a</div>`;
  }
  const parts = [];
  if (odds.details) parts.push(`<b>Spread</b> ${escapeHtml(odds.details)}`);
  if (odds.overUnder !== null && odds.overUnder !== undefined) {
    parts.push(`<b>O/U</b> ${escapeHtml(odds.overUnder)}`);
  }
  if (odds.moneyline) {
    const home = fmtMoneyLine(odds.moneyline.home);
    const away = fmtMoneyLine(odds.moneyline.away);
    if (home !== '–' || away !== '–') {
      parts.push(`<b>ML</b> ${away} / ${home}`);
    }
  }
  const provider = odds.provider ? `<span class="provider">${escapeHtml(odds.provider)}</span>` : '';
  return `<div class="odds">${parts.join(' · ')}${provider}</div>`;
}

function lineScoreRow(team, side) {
  if (!team || !team.linescores || team.linescores.length === 0) return '';
  const cells = team.linescores
    .map((l) => {
      const label = l.period === 5 ? 'OT' : `Q${l.period}`;
      return `<span class="q"><em>${label}</em>${escapeHtml(l.displayValue ?? l.value)}</span>`;
    })
    .join('');
  return `<div class="linescores ${side}">${cells}</div>`;
}

function gameCard(game) {
  const cls = game.status.state;
  const meta = [game.venue, game.broadcast].filter(Boolean).join(' · ');
  return `
    <article class="card ${cls}" data-id="${escapeHtml(game.id)}">
      <div class="card-head">
        ${statusBadge(game.status)}
        <span class="meta">${escapeHtml(meta)}</span>
      </div>
      <div class="matchup">
        ${teamBlock(game.away, 'away')}
        <div class="at">@</div>
        ${teamBlock(game.home, 'home')}
      </div>
      <div class="line-row">
        ${lineScoreRow(game.away, 'away')}
        ${lineScoreRow(game.home, 'home')}
      </div>
      ${oddsLine(game.odds)}
    </article>`;
}

function render(data) {
  const games = data.games || [];
  const liveCount = games.filter((g) => g.status.state === 'live').length;

  const dateOpts = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  $dateLine.textContent = `Week ${data.week ?? '—'} · ${new Date().toLocaleDateString('en-US', dateOpts)}`;

  if (games.length === 0) {
    $games.innerHTML = `<div class="loading">No games found for today.</div>`;
  } else {
    $games.innerHTML = games.map(gameCard).join('');
  }

  const when = new Date(data.updated).toLocaleTimeString('en-US');
  $updated.textContent = `Updated ${when}${liveCount ? ` · ${liveCount} live` : ''}`;
  document.body.classList.toggle('has-live', liveCount > 0);
}

async function loadGames() {
  try {
    const res = await fetch('/api/games', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    render(data);
    firstLoad = false;
  } catch (err) {
    $games.innerHTML = `<div class="error">Failed to load games: ${escapeHtml(err.message)}</div>`;
  }
  countdown = REFRESH_MS / 1000;
  $countdown.textContent = countdown;
}

setInterval(() => {
  countdown -= 1;
  if (countdown <= 0) countdown = REFRESH_MS / 1000;
  $countdown.textContent = countdown;
}, 1000);

loadGames();
setInterval(loadGames, REFRESH_MS);
