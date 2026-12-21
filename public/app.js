/* NFL Sportsbook client — live scores + bet tracker */
const REFRESH_MS = 45_000;
let countdown = REFRESH_MS / 1000;

let state = { games: [], bets: [], week: null, updated: null };
let betDraft = null; // { gameId, sportsbook, type, pick, odds, amount }
let wizardStep = 'book';

const $games = document.getElementById('games');
const $updated = document.getElementById('updated');
const $countdown = document.getElementById('countdown');
const $dateLine = document.getElementById('date-line');
const $summary = document.getElementById('summary');
const $betsList = document.getElementById('bets-list');
const $brOpening = document.getElementById('br-opening');
const $brCurrent = document.getElementById('br-current');
const $brPl = document.getElementById('br-pl');
const $brInplay = document.getElementById('br-inplay');
const $brAvailable = document.getElementById('br-available');
const $brInput = document.getElementById('br-input');
const $brSet = document.getElementById('br-set');
const $exportBtn = document.getElementById('export-btn');
const $purgeBtn = document.getElementById('purge-btn');
const $overlay = document.getElementById('modal-overlay');
const $modalBody = document.getElementById('modal-body');
const $modalClose = document.getElementById('modal-close');
const $toast = document.getElementById('toast');

/* ---------- helpers ---------- */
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

function fmtAmerican(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '–';
  const v = Number(n);
  return v > 0 ? `+${v}` : String(v);
}

function fmtMoney(amount) {
  const v = Number(amount) || 0;
  return `$${Math.abs(v).toFixed(2)}`;
}

function fmtSigned(amount) {
  const v = Number(amount) || 0;
  return `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(2)}`;
}

function fmtLine(line) {
  const v = Number(line);
  if (!Number.isFinite(v)) return '–';
  return v > 0 ? `+${v}` : String(v);
}

function gameById(id) {
  return state.games.find((g) => g.id === id);
}

function showToast(message, kind = 'ok') {
  $toast.textContent = message;
  $toast.className = `toast show ${kind}`;
  clearTimeout($toast._t);
  $toast._t = setTimeout(() => {
    $toast.className = 'toast hidden';
  }, 3200);
}

/* ---------- games rendering ---------- */
function teamBlock(team, side) {
  if (!team) return '';
  const record = team.record ? `<span class="record">${escapeHtml(team.record)}</span>` : '';
  const colorBar = team.color ? `<span class="team-color" style="background:${escapeHtml(team.color)}"></span>` : '';
  return `
    <div class="team ${side}">
      ${team.logo ? `<img class="logo" src="${escapeHtml(team.logo)}" alt="${escapeHtml(team.abbr)} logo" loading="lazy" onerror="this.remove()">` : `<span class="logo-fallback">${escapeHtml(team.abbr)}</span>`}
      <div class="team-meta">
        <span class="team-name">${escapeHtml(team.displayName || team.shortName)}${colorBar}</span>
        ${record}
      </div>
      <span class="score">${fmtScore(team.score)}</span>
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
  if (!odds) return `<div class="odds empty">Spread: n/a</div>`;
  const parts = [];
  if (odds.details) parts.push(`<b>Spread</b> ${escapeHtml(odds.details)}`);
  if (odds.overUnder !== null && odds.overUnder !== undefined) {
    parts.push(`<b>O/U</b> ${escapeHtml(odds.overUnder)}`);
  }
  if (odds.moneyline) {
    const home = fmtAmerican(odds.moneyline.home);
    const away = fmtAmerican(odds.moneyline.away);
    if (home !== '–' || away !== '–') parts.push(`<b>ML</b> ${away} / ${home}`);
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
  const meta = [game.venue, game.broadcast].filter(Boolean).join(' · ');
  return `
    <article class="card ${game.status.state}" data-id="${escapeHtml(game.id)}" data-state="${game.status.state}">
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
      ${game.status.state === 'scheduled' ? '<div class="bet-hint">Tap to place a tracked bet</div>' : ''}
    </article>`;
}

function renderGames() {
  const games = state.games;
  const liveCount = games.filter((g) => g.status.state === 'live').length;

  const dateOpts = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  $dateLine.textContent = `Week ${state.week ?? '—'} · ${new Date().toLocaleDateString('en-US', dateOpts)}`;

  $games.innerHTML =
    games.length === 0
      ? `<div class="loading">No games found for today.</div>`
      : games.map(gameCard).join('');

  const when = state.updated ? new Date(state.updated).toLocaleTimeString('en-US') : '—';
  $updated.textContent = `Updated ${when}${liveCount ? ` · ${liveCount} live` : ''}`;
  document.body.classList.toggle('has-live', liveCount > 0);
}

/* ---------- bets rendering ---------- */
const TYPE_LABEL = { moneyline: 'Moneyline', spread: 'Spread', over: 'Over', under: 'Under' };

function pickLabel(bet) {
  if (bet.type === 'over') return `Over ${bet.line}`;
  if (bet.type === 'under') return `Under ${bet.line}`;
  if (bet.type === 'spread') return `${bet.pick} ${fmtLine(bet.line)}`;
  return bet.pick;
}

function betStatusBadge(bet) {
  if (bet.status === 'open') return `<span class="bstatus open">Open</span>`;
  if (bet.status === 'won') return `<span class="bstatus won">Won ${fmtSigned(bet.profit)}</span>`;
  if (bet.status === 'lost') return `<span class="bstatus lost">Lost ${fmtSigned(bet.profit)}</span>`;
  return `<span class="bstatus push">Push ${fmtMoney(bet.amount)} back</span>`;
}

function betRow(bet) {
  const del = bet.status === 'open'
    ? `<button class="bet-del" data-del="${escapeHtml(bet.id)}" title="Delete bet" aria-label="Delete bet">&times;</button>`
    : '';
  return `
    <div class="bet ${bet.status}" data-bet-id="${escapeHtml(bet.id)}">
      <div class="bet-main">
        <span class="bet-game">${escapeHtml(bet.gameName)}</span>
        <span class="bet-sportsbook">${escapeHtml(bet.sportsbook)}</span>
        <span class="bet-type">${TYPE_LABEL[bet.type]}</span>
        <span class="bet-pick">${escapeHtml(pickLabel(bet))}</span>
      </div>
      <div class="bet-meta">
        <span class="bet-odds">@ ${fmtAmerican(bet.odds)}</span>
        <span class="bet-amount">${fmtMoney(bet.amount)}</span>
        ${betStatusBadge(bet)}
      </div>
      ${del}
    </div>`;
}

function renderBets() {
  const bets = state.bets;
  const open = bets.filter((b) => b.status === 'open');
  const won = bets.filter((b) => b.status === 'won');
  const lost = bets.filter((b) => b.status === 'lost');
  const pushed = bets.filter((b) => b.status === 'push');

  const totalWagered = bets.reduce((s, b) => s + Number(b.amount), 0);
  const openAmount = open.reduce((s, b) => s + Number(b.amount), 0);
  const wonProfit = won.reduce((s, b) => s + Number(b.profit || 0), 0);
  const lostProfit = lost.reduce((s, b) => s + Number(b.profit || 0), 0);
  const net = wonProfit + lostProfit;

  $summary.innerHTML = `
    <span>Wagered <b>${fmtMoney(totalWagered)}</b></span>
    <span>Open <b>${fmtMoney(openAmount)}</b> (${open.length})</span>
    <span class="pos">Won <b>${fmtSigned(wonProfit)}</b></span>
    <span class="neg">Lost <b>${fmtSigned(lostProfit)}</b></span>
    <span class="${net >= 0 ? 'pos' : 'neg'}">Net <b>${fmtSigned(net)}</b></span>
  `;

  if (bets.length === 0) {
    $betsList.innerHTML = `<div class="no-bets">No bets yet — click a scheduled game to add one.</div>`;
    return;
  }

  const sorted = [...bets].sort((a, b) => {
    const order = { open: 0, won: 1, lost: 1, push: 1 };
    return order[a.status] - order[b.status] || new Date(b.createdAt) - new Date(a.createdAt);
  });
  $betsList.innerHTML = sorted.map(betRow).join('');
}

/* ---------- bankroll ---------- */
function renderBankroll(br) {
  $brOpening.textContent = fmtMoney(br.opening);
  $brCurrent.textContent = fmtMoney(br.current);
  $brPl.textContent = fmtSigned(br.settledProfit);
  $brInplay.textContent = fmtMoney(br.inPlay);
  $brAvailable.textContent = fmtMoney(br.available);
  $brInput.value = br.opening || '';
  const down = Number(br.current) < Number(br.opening);
  $brCurrent.classList.toggle('neg', down);
  $brCurrent.classList.toggle('pos', !down);
}

async function loadBankroll() {
  try {
    const res = await fetch('/api/bankroll', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    renderBankroll(await res.json());
  } catch (err) {
    /* non-fatal */
  }
}

$brSet.addEventListener('click', async () => {
  const v = Number($brInput.value);
  if (!Number.isFinite(v) || v < 0) {
    return showToast('Enter a valid opening bankroll (0 or more).', 'err');
  }
  try {
    const res = await fetch('/api/bankroll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ opening: v }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    showToast('Opening bankroll updated.');
    await loadBankroll();
  } catch (err) {
    showToast(err.message, 'err');
  }
});

$exportBtn.addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = '/api/export';
  document.body.appendChild(a);
  a.click();
  a.remove();
});

$purgeBtn.addEventListener('click', async () => {
  const n = state.bets.length;
  if (n === 0) return showToast('No history to purge.', 'err');
  const ok = window.confirm(
    `Delete all ${n} bet(s) and reset your opening bankroll to $0? This cannot be undone.`
  );
  if (!ok) return;
  try {
    const res = await fetch('/api/bets', { method: 'DELETE' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    showToast(`Purged ${n} bet(s). History cleared.`);
    await Promise.all([loadBets(), loadBankroll()]);
  } catch (err) {
    showToast('Could not purge history.', 'err');
  }
});

/* ---------- data loading ---------- */
async function loadGames() {
  try {
    const res = await fetch('/api/games', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.games = data.games || [];
    state.week = data.week;
    state.updated = data.updated;
    renderGames();
  } catch (err) {
    $games.innerHTML = `<div class="error">Failed to load games: ${escapeHtml(err.message)}</div>`;
  }
}

async function loadBets() {
  try {
    const res = await fetch('/api/bets', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.bets = data.bets || [];
    renderBets();
  } catch (err) {
    $betsList.innerHTML = `<div class="error">Failed to load bets: ${escapeHtml(err.message)}</div>`;
  }
}

async function refreshAll() {
  await Promise.all([loadGames(), loadBets(), loadBankroll()]);
  countdown = REFRESH_MS / 1000;
  $countdown.textContent = countdown;
}

/* ---------- modal wizard ---------- */
function openBetModal(gameId) {
  betDraft = { gameId, sportsbook: null, type: null, pick: null, odds: null, amount: null };
  wizardStep = 'book';
  renderModal();
  $overlay.classList.remove('hidden');
}

function closeModal() {
  $overlay.classList.add('hidden');
  betDraft = null;
}

function modalGame() {
  return gameById(betDraft?.gameId);
}

function defaultOdds() {
  const g = modalGame();
  const o = g?.odds;
  if (!o) return null;
  if (betDraft.type === 'moneyline') {
    return betDraft.pick === g.home.abbr ? o.moneyline?.home : o.moneyline?.away;
  }
  if (betDraft.type === 'spread') {
    return betDraft.pick === g.home.abbr ? o.spreadOdds?.home : o.spreadOdds?.away;
  }
  if (betDraft.type === 'over') return o.totalOdds?.over;
  if (betDraft.type === 'under') return o.totalOdds?.under;
  return null;
}

function stepTitle() {
  if (wizardStep === 'book') return 'Which sportsbook are you using?';
  if (wizardStep === 'type') return 'What type of bet?';
  if (wizardStep === 'pick') return betDraft.type === 'spread' ? 'Pick a side (spread)' : 'Pick a team (moneyline)';
  return 'Enter odds & amount';
}

function backButton() {
  if (wizardStep === 'pick') return `<button class="back" data-back>← Back</button>`;
  if (wizardStep === 'details') return `<button class="back" data-back>← Back</button>`;
  return '';
}

function renderModal() {
  const g = modalGame();
  if (!g) return closeModal();
  const title = stepTitle();
  let body = '';

  if (wizardStep === 'book') {
    body = `
      <div class="m-title">${escapeHtml(g.name)}</div>
      <p class="m-sub">${escapeHtml(title)}</p>
      <div class="m-options">
        <button class="opt big" data-book="Kaiyun">Kaiyun</button>
        <button class="opt big" data-book="1xBet">1xBet</button>
      </div>`;
  } else if (wizardStep === 'type') {
    const o = g.odds;
    const spread = o?.details || 'n/a';
    const total = o?.overUnder ?? 'n/a';
    body = `
      <div class="m-title">${escapeHtml(g.name)}</div>
      <p class="m-sub">${escapeHtml(title)} · <span class="book-chip">${escapeHtml(betDraft.sportsbook)}</span></p>
      <div class="m-options grid2">
        <button class="opt" data-type="moneyline">Moneyline</button>
        <button class="opt" data-type="spread">Spread <em>${escapeHtml(spread)}</em></button>
        <button class="opt" data-type="over">Over <em>${escapeHtml(total)}</em></button>
        <button class="opt" data-type="under">Under <em>${escapeHtml(total)}</em></button>
      </div>
      ${backButton()}`;
  } else if (wizardStep === 'pick') {
    const o = g.odds;
    const home = g.home, away = g.away;
    const homeLine = betDraft.type === 'spread' ? fmtLine(o?.spreadLine?.home) : fmtAmerican(o?.moneyline?.home);
    const awayLine = betDraft.type === 'spread' ? fmtLine(o?.spreadLine?.away) : fmtAmerican(o?.moneyline?.away);
    body = `
      <div class="m-title">${escapeHtml(g.name)}</div>
      <p class="m-sub">${escapeHtml(title)} · <span class="book-chip">${escapeHtml(betDraft.sportsbook)}</span></p>
      <div class="m-options grid2">
        <button class="opt team" data-pick="${escapeHtml(away.abbr)}">
          <span class="t-abbr">${escapeHtml(away.abbr)}</span>
          <span class="t-name">${escapeHtml(away.displayName)}</span>
          <span class="t-line">${escapeHtml(awayLine)}</span>
        </button>
        <button class="opt team" data-pick="${escapeHtml(home.abbr)}">
          <span class="t-abbr">${escapeHtml(home.abbr)}</span>
          <span class="t-name">${escapeHtml(home.displayName)}</span>
          <span class="t-line">${escapeHtml(homeLine)}</span>
        </button>
      </div>
      ${backButton()}`;
  } else {
    // details
    const defOdds = defaultOdds();
    const pickDesc = pickLabel({
      type: betDraft.type,
      pick: betDraft.pick,
      line: betDraft.type === 'spread'
        ? (betDraft.pick === g.home.abbr ? g.odds?.spreadLine?.home : g.odds?.spreadLine?.away)
        : g.odds?.overUnder,
    });
    body = `
      <div class="m-title">${escapeHtml(g.name)}</div>
      <p class="m-sub">${escapeHtml(betDraft.sportsbook)} · ${TYPE_LABEL[betDraft.type]} · <b>${escapeHtml(pickDesc)}</b></p>
      <form id="bet-form" novalidate>
        <label>Odds <em>(American, default = vegas)</em>
          <input type="text" inputmode="decimal" id="bet-odds" value="${defOdds ?? ''}" placeholder="-110">
        </label>
        <label>Amount bet <em>(required)</em>
          <input type="number" inputmode="decimal" id="bet-amount" min="0.01" step="0.01" placeholder="50.00" autofocus>
        </label>
        <div class="payout-preview" id="payout-preview"></div>
        <div class="m-actions">
          ${backButton()}
          <button type="submit" class="place">Place bet</button>
        </div>
      </form>`;
  }

  $modalBody.innerHTML = `<h2 id="modal-title" class="sr-only">Place bet</h2>${body}`;
  const amountInput = document.getElementById('bet-amount');
  if (amountInput) {
    amountInput.addEventListener('input', updatePayoutPreview);
    document.getElementById('bet-odds')?.addEventListener('input', updatePayoutPreview);
    updatePayoutPreview();
  }
}

function updatePayoutPreview() {
  const el = document.getElementById('payout-preview');
  if (!el) return;
  const odds = Number(document.getElementById('bet-odds')?.value);
  const amount = Number(document.getElementById('bet-amount')?.value);
  if (!Number.isFinite(odds) || odds === 0 || !Number.isFinite(amount) || amount <= 0) {
    el.textContent = '';
    return;
  }
  const profit = odds > 0 ? amount * (odds / 100) : amount * (100 / -odds);
  el.textContent = `To win ${fmtMoney(profit)} · total payout ${fmtMoney(amount + profit)}`;
}

async function submitBet(e) {
  e.preventDefault();
  const odds = Number(document.getElementById('bet-odds').value);
  const amount = Number(document.getElementById('bet-amount').value);
  if (!Number.isFinite(odds) || odds === 0) return showToast('Enter valid odds (e.g. -110 or +150).', 'err');
  if (!Number.isFinite(amount) || amount <= 0) return showToast('Enter an amount greater than zero.', 'err');

  betDraft.odds = odds;
  betDraft.amount = amount;

  const payload = {
    gameId: betDraft.gameId,
    sportsbook: betDraft.sportsbook,
    type: betDraft.type,
    pick: betDraft.pick,
    odds,
    amount,
  };

  try {
    const res = await fetch('/api/bets', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    closeModal();
    showToast(`Bet placed: ${payload.sportsbook} ${TYPE_LABEL[payload.type]} @ ${fmtAmerican(odds)} for ${fmtMoney(amount)}`);
    await loadBets();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/* ---------- event delegation ---------- */
$games.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  if (card.dataset.state !== 'scheduled') {
    showToast('Betting is only open for games that haven\u2019t started yet.', 'err');
    return;
  }
  openBetModal(card.dataset.id);
});

$modalBody.addEventListener('click', (e) => {
  const book = e.target.closest('[data-book]');
  if (book) {
    betDraft.sportsbook = book.dataset.book;
    wizardStep = 'type';
    return renderModal();
  }
  const type = e.target.closest('[data-type]');
  if (type) {
    betDraft.type = type.dataset.type;
    if (betDraft.type === 'over' || betDraft.type === 'under') {
      betDraft.pick = betDraft.type;
      wizardStep = 'details';
    } else {
      wizardStep = 'pick';
    }
    return renderModal();
  }
  const pick = e.target.closest('[data-pick]');
  if (pick) {
    betDraft.pick = pick.dataset.pick;
    wizardStep = 'details';
    return renderModal();
  }
  const back = e.target.closest('[data-back]');
  if (back) {
    if (wizardStep === 'details' && (betDraft.type === 'over' || betDraft.type === 'under')) wizardStep = 'type';
    else if (wizardStep === 'details') wizardStep = 'pick';
    else if (wizardStep === 'pick') wizardStep = 'type';
    return renderModal();
  }
});

$modalBody.addEventListener('submit', (e) => {
  if (e.target.id === 'bet-form') submitBet(e);
});

$betsList.addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (!del) return;
  try {
    const res = await fetch(`/api/bets/${del.dataset.del}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Bet removed.');
      await loadBets();
    } else {
      showToast('Could not remove bet.', 'err');
    }
  } catch {
    showToast('Could not remove bet.', 'err');
  }
});

$modalClose.addEventListener('click', closeModal);
$overlay.addEventListener('click', (e) => {
  if (e.target === $overlay) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$overlay.classList.contains('hidden')) closeModal();
});

/* ---------- boot ---------- */
setInterval(() => {
  countdown -= 1;
  if (countdown <= 0) countdown = REFRESH_MS / 1000;
  $countdown.textContent = countdown;
}, 1000);

refreshAll();
setInterval(refreshAll, REFRESH_MS);
