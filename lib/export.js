// lib/export.js
// Generates a real .xlsx workbook with zero dependencies, formatted like the
// "Fun Money.xlsx" betting ledger:
//   A-L: Purse | Sport | Bookie | Date | Bet | Risk | Odds | To Win | PL | Result | Gross | Profit
//   N-O: a small summary block (Wins/Losses/Push/Win %, bankroll).
// The file is a minimal OOXML spreadsheet: a ZIP (store) of XML parts.

const HEADERS = ['Purse', 'Sport', 'Bookie', 'Date', 'Bet', 'Risk', 'Odds', 'To Win', 'PL', 'Result', 'Gross', 'Profit'];

// Style indices into styles.xml cellXfs.
const S = { text: 0, header: 1, date: 2, money: 3, pct: 4 };

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtAmerican(n) {
  const v = Number(n);
  return v > 0 ? `+${v}` : String(v);
}

function fmtLine(line) {
  const v = Number(line);
  if (!Number.isFinite(v)) return '';
  return v > 0 ? `+${v}` : String(v);
}

// Excel serial date (days since 1899-12-30), from the local calendar date.
function excelSerial(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.round(
    (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000
  );
}

function teamName(bet, abbr) {
  if (abbr === bet.homeAbbr) return bet.homeName || bet.homeAbbr || abbr;
  if (abbr === bet.awayAbbr) return bet.awayName || bet.awayAbbr || abbr;
  return abbr || '';
}

function pickLabel(bet) {
  if (bet.type === 'over') return `Over ${bet.line}`;
  if (bet.type === 'under') return `Under ${bet.line}`;
  if (bet.type === 'spread') return `${teamName(bet, bet.pick)} ${fmtLine(bet.line)}`;
  return `${teamName(bet, bet.pick)} ML`;
}

function toWin(amount, odds) {
  const o = Number(odds);
  if (o > 0) return amount * (o / 100);
  if (o < 0) return amount * (100 / -o);
  return amount; // even money (+100)
}

function statusLabel(status) {
  return { won: 'Win', lost: 'Loss', push: 'Push', open: 'Open' }[status] || status;
}

function esc(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function cellXml(cell) {
  const sAttr = cell.s ? ` s="${cell.s}"` : '';
  if (cell.t === 'n') {
    const v = cell.v;
    if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) {
      return `<c${sAttr}></c>`;
    }
    return `<c${sAttr}><v>${Number(v)}</v></c>`;
  }
  return `<c t="inlineStr"${sAttr}><is><t xml:space="preserve">${esc(cell.v ?? '')}</t></is></c>`;
}

// Build the list of placed cells as { r, c, cell }.
function buildCells(bets, opening) {
  const cells = [];
  HEADERS.forEach((h, i) => cells.push({ r: 1, c: i + 1, cell: { t: 's', v: h, s: S.header } }));

  const sorted = [...bets].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  let running = Number(opening) || 0;

  sorted.forEach((b, i) => {
    const r = i + 2;
    const purse = running; // bankroll at the time this bet was placed
    if (b.status !== 'open') running += Number(b.profit) || 0;

    const away = b.awayName || b.awayAbbr || '';
    const home = b.homeName || b.homeAbbr || '';
    const risk = Number(b.amount);
    const win = round2(toWin(risk, b.odds));
    const settled = b.status !== 'open';
    const pl = settled ? round2(b.profit) : null;
    const gross = settled
      ? b.status === 'won'
        ? round2(risk + (Number(b.profit) || 0))
        : b.status === 'push'
          ? round2(risk)
          : 0
      : null;

    const row = [
      { t: 'n', v: round2(purse), s: S.money },                       // Purse
      { t: 's', v: 'Football' },                                      // Sport
      { t: 's', v: b.sportsbook },                                    // Bookie
      { t: 'n', v: excelSerial(b.createdAt), s: S.date },             // Date
      { t: 's', v: `${away} vs ${home}` },                            // Bet
      { t: 'n', v: round2(risk), s: S.money },                        // Risk
      { t: 's', v: `${pickLabel(b)} (${fmtAmerican(b.odds)})` },      // Odds
      { t: 'n', v: win, s: S.money },                                 // To Win
      { t: 'n', v: pl, s: S.money },                                  // PL
      { t: 's', v: statusLabel(b.status) },                           // Result
      { t: 'n', v: gross, s: S.money },                               // Gross
      { t: 'n', v: pl, s: S.money },                                  // Profit
    ];
    row.forEach((cell, ci) => cells.push({ r, c: ci + 1, cell }));
  });

  // Summary block to the right (columns N-O), below the table.
  const wins = bets.filter((b) => b.status === 'won').length;
  const losses = bets.filter((b) => b.status === 'lost').length;
  const pushes = bets.filter((b) => b.status === 'push').length;
  const settledBets = bets.filter((b) => b.status !== 'open');
  const net = round2(settledBets.reduce((s, b) => s + (Number(b.profit) || 0), 0));
  const totalRisk = round2(bets.reduce((s, b) => s + (Number(b.amount) || 0), 0));
  const current = round2((Number(opening) || 0) + net);
  const winPct = wins + losses > 0 ? wins / (wins + losses) : null;

  const summary = [
    { label: 'Wins', value: wins, s: S.text },
    { label: 'Losses', value: losses, s: S.text },
    { label: 'Push', value: pushes, s: S.text },
    { label: 'Win Percentage', value: winPct, s: S.pct },
    { label: 'Opening Bankroll', value: round2(opening), s: S.money },
    { label: 'Current Bankroll', value: current, s: S.money },
    { label: 'Total Risk', value: totalRisk, s: S.money },
    { label: 'Net Profit', value: net, s: S.money },
  ];
  const summaryStart = sorted.length + 3; // leave one blank row after the table
  summary.forEach((it, i) => {
    const r = summaryStart + i;
    cells.push({ r, c: 14, cell: { t: 's', v: it.label, s: S.text } });
    cells.push({ r, c: 15, cell: { t: 'n', v: it.value, s: it.s } });
  });

  return cells;
}

function sheetXml(cells) {
  const byRow = new Map();
  let maxRow = 0;
  for (const { r, c, cell } of cells) {
    if (!byRow.has(r)) byRow.set(r, new Map());
    byRow.get(r).set(c, cell);
    if (r > maxRow) maxRow = r;
  }
  const rows = [];
  for (let r = 1; r <= maxRow; r++) {
    const m = byRow.get(r);
    if (!m) {
      rows.push('<row/>');
      continue;
    }
    const maxCol = Math.max(...m.keys());
    let html = '<row>';
    for (let c = 1; c <= maxCol; c++) {
      const cell = m.get(c);
      html += cell ? cellXml(cell) : '<c></c>';
    }
    html += '</row>';
    rows.push(html);
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

const PARTS = {
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Bets" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF000000"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>
<xf numFmtId="10" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`,
};

/* ---------- minimal ZIP (store method) ---------- */
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStore(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const body = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const crc = crc32(body);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(body.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    local.push(lh, nameBuf, body);

    const start = offset;
    offset += 30 + nameBuf.length + body.length;

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(body.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(start, 42);
    central.push(ch, nameBuf);
  }

  const centralSize = central.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...local, ...central, eocd]);
}

export function buildXlsx(bets, opening) {
  const parts = {
    ...PARTS,
    'xl/worksheets/sheet1.xml': sheetXml(buildCells(bets, opening)),
  };
  return zipStore(Object.entries(parts).map(([name, data]) => ({ name, data })));
}
