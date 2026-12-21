// lib/bets.js
// Persistent bet tracking: stores bets to data/bets.json, settles open bets
// automatically once their game goes final.

import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const BETS_FILE = path.join(DATA_DIR, 'bets.json');

const SPORTSBOOKS = new Set(['Kaiyun', '1xBet']);
const TYPES = new Set(['moneyline', 'spread', 'over', 'under']);

async function readBets() {
  try {
    const raw = await fs.readFile(BETS_FILE, 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function writeBets(bets) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(BETS_FILE, JSON.stringify(bets, null, 2), 'utf8');
}

export async function listBets(games) {
  const bets = await readBets();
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
  if (changed) await writeBets(bets);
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

  const bets = await readBets();
  bets.push(bet);
  await writeBets(bets);
  return bet;
}

export async function deleteBet(id) {
  const bets = await readBets();
  const idx = bets.findIndex((b) => b.id === id);
  if (idx === -1) return false;
  bets.splice(idx, 1);
  await writeBets(bets);
  return true;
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
