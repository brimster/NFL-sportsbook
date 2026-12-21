// lib/bets.js
// Persistent bet + bankroll store. State is loaded into memory once at startup
// (initStore) and written to disk atomically on every change, so open bets,
// settled history, and the bankroll all survive an app restart.

import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const BETS_FILE = path.join(DATA_DIR, 'bets.json');
const BANKROLL_FILE = path.join(DATA_DIR, 'bankroll.json');

const SPORTSBOOKS = new Set(['Kaiyun', '1xBet']);
const TYPES = new Set(['moneyline', 'spread', 'over', 'under']);

// In-memory state (source of truth during a run), mirrored to disk on change.
let bets = [];
let bankroll = { opening: 0 };

/* ---------- persistence primitives ---------- */

// Serialize writes so concurrent requests can't interleave a read-modify-write.
let writeQueue = Promise.resolve();

function persist(file, data) {
  const task = async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    // Keep the previous good copy as a backup before swapping in the new one.
    try {
      await fs.copyFile(file, `${file}.bak`);
    } catch {
      /* no previous file yet */
    }
    await fs.rename(tmp, file);
  };
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => {});
  return run;
}

async function loadJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    // Primary missing/corrupt → try the backup before giving up.
    try {
      return JSON.parse(await fs.readFile(`${file}.bak`, 'utf8'));
    } catch {
      return fallback;
    }
  }
}

// Load all persisted state. Called once on server startup before listening.
export async function initStore() {
  const rawBets = await loadJson(BETS_FILE, []);
  bets = Array.isArray(rawBets) ? rawBets : [];

  const rawBankroll = await loadJson(BANKROLL_FILE, { opening: 0 });
  const opening = Number(rawBankroll?.opening);
  bankroll = { opening: Number.isFinite(opening) && opening >= 0 ? opening : 0 };

  return { bets: bets.length, opening: bankroll.opening };
}

/* ---------- bets ---------- */

export async function listBets(games) {
  const gamesById = new Map(games.map((g) => [g.id, g]));
  let changed = false;
  for (const bet of bets) {
    if (bet.status !== 'open') continue;
    const game = gamesById.get(bet.gameId);
    if (!game || game.status.state !== 'final') continue;
    const result = settle(bet, game);
    if (result) {
      bet.status = result.outcome;
      bet.profit = result.profit;
      bet.payout = result.payout;
      bet.settledAt = new Date().toISOString();
      changed = true;
    }
  }
  if (changed) await persist(BETS_FILE, bets);
  return bets;
}

export async function createBet(input, games) {
  const game = games.find((g) => g.id === input.gameId);
  if (!game) throw new Error('Game not found.');
  if (game.status.state !== 'scheduled') {
    throw new Error('Betting is closed for this game (it has already started).');
  }
  if (!SPORTSBOOKS.has(input.sportsbook)) throw new Error('Invalid sportsbook.');
  if (!TYPES.has(input.type)) throw new Error('Invalid bet type.');

  const amount = Number(input.amount);
  const odds = Number(input.odds);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be greater than zero.');
  if (!Number.isFinite(odds) || odds === 0) throw new Error('Odds must be a non-zero number.');

  const home = game.home;
  const away = game.away;
  if (!home || !away) throw new Error('Game has no teams.');

  let pick = input.pick;
  let line = null;
  if (input.type === 'moneyline') {
    if (pick !== home.abbr && pick !== away.abbr) throw new Error('Pick must be a team for a moneyline bet.');
  } else if (input.type === 'spread') {
    if (pick !== home.abbr && pick !== away.abbr) throw new Error('Pick must be a team for a spread bet.');
    const sp = game.odds?.spread;
    if (sp == null) throw new Error('No spread available for this game.');
    line = pick === home.abbr ? sp : -sp;
  } else {
    // over / under: the pick is the type itself
    pick = input.type;
    const total = game.odds?.overUnder;
    if (total == null) throw new Error('No total available for this game.');
    line = total;
  }

  const bet = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    gameId: game.id,
    gameName: game.shortName || game.name,
    homeAbbr: home.abbr,
    awayAbbr: away.abbr,
    homeName: home.shortName || home.abbr,
    awayName: away.shortName || away.abbr,
    sportsbook: input.sportsbook,
    type: input.type,
    pick,
    odds,
    amount,
    line,
    status: 'open',
    profit: null,
    payout: null,
    settledAt: null,
  };

  bets.push(bet);
  await persist(BETS_FILE, bets);
  return bet;
}

export async function deleteBet(id) {
  const idx = bets.findIndex((b) => b.id === id);
  if (idx === -1) return false;
  bets.splice(idx, 1);
  await persist(BETS_FILE, bets);
  return true;
}

export async function purgeAll() {
  const count = bets.length;
  bets = [];
  bankroll = { opening: 0 };
  await persist(BETS_FILE, bets);
  await persist(BANKROLL_FILE, bankroll);
  return { purged: count };
}

function settle(bet, game) {
  const home = game.home;
  const away = game.away;
  const homeScore = home?.score;
  const awayScore = away?.score;
  if (homeScore == null || awayScore == null) return null;

  const pickIsHome = bet.pick === home.abbr;
  const pickScore = pickIsHome ? homeScore : awayScore;
  const oppScore = pickIsHome ? awayScore : homeScore;

  let outcome;
  if (bet.type === 'moneyline') {
    outcome = pickScore > oppScore ? 'won' : pickScore < oppScore ? 'lost' : 'push';
  } else if (bet.type === 'spread') {
    const margin = pickScore - oppScore;
    const need = -bet.line;
    outcome = margin > need ? 'won' : margin < need ? 'lost' : 'push';
  } else {
    const total = homeScore + awayScore;
    if (bet.type === 'over') outcome = total > bet.line ? 'won' : total < bet.line ? 'lost' : 'push';
    else outcome = total < bet.line ? 'won' : total > bet.line ? 'lost' : 'push';
  }

  const profit = computeProfit(bet.amount, bet.odds, outcome);
  const payout = outcome === 'lost' ? 0 : outcome === 'push' ? bet.amount : bet.amount + profit;
  return { outcome, profit, payout };
}

function computeProfit(amount, odds, outcome) {
  if (outcome === 'lost') return -amount;
  if (outcome === 'push') return 0;
  if (odds > 0) return amount * (odds / 100);
  if (odds < 0) return amount * (100 / -odds);
  return amount; // even money (+100)
}

/* ---------- bankroll ---------- */

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export async function getBankroll() {
  return { opening: bankroll.opening };
}

export async function setBankroll(opening) {
  const n = Number(opening);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error('Bankroll must be a non-negative number.');
  }
  bankroll = { opening: n, updatedAt: new Date().toISOString() };
  await persist(BANKROLL_FILE, bankroll);
  return bankroll;
}

// Current bankroll = opening + net profit of all settled bets.
// Open bets are "at risk" (shown as inPlay) until they settle.
export function bankrollSummary(bets, opening) {
  const settled = bets.filter((b) => b.status !== 'open');
  const settledProfit = settled.reduce((s, b) => s + (Number(b.profit) || 0), 0);
  const inPlay = bets.filter((b) => b.status === 'open').reduce((s, b) => s + (Number(b.amount) || 0), 0);
  const current = Number(opening) + settledProfit;
  return {
    opening: round2(opening),
    settledProfit: round2(settledProfit),
    inPlay: round2(inPlay),
    current: round2(current),
    available: round2(current - inPlay),
  };
}
