// lib/export.js
// Generates a real .xlsx workbook with zero dependencies.
// The file is a minimal OOXML spreadsheet: a ZIP (store, no compression) of XML
// parts, with an inline-string worksheet so Excel can open it natively.

const TYPE_LABEL = { moneyline: 'Moneyline', spread: 'Spread', over: 'Over', under: 'Under' };

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtLine(line) {
  const v = Number(line);
  if (!Number.isFinite(v)) return '';
  return v > 0 ? `+${v}` : String(v);
}

function pickLabel(bet) {
  if (bet.type === 'over') return `Over ${bet.line}`;
  if (bet.type === 'under') return `Under ${bet.line}`;
  if (bet.type === 'spread') return `${bet.pick} ${fmtLine(bet.line)}`;
  return bet.pick;
}

function esc(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function textCell(value, style) {
  const s = style ? ' s="1"' : '';
  return `<c t="inlineStr"${s}><is><t xml:space="preserve">${esc(value ?? '')}</t></is></c>`;
}

function numCell(value, style) {
  const s = style ? ' s="1"' : '';
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) {
    return style ? `<c${s}></c>` : '<c></c>';
  }
  return `<c${s}><v>${Number(value)}</v></c>`;
}

// Build one row of cells; a running "purse" (bankroll at time of bet) is threaded through.
function buildRows(bets, opening) {
  const sorted = [...bets].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  let running = Number(opening) || 0;
  const rows = [];
  for (const b of sorted) {
    const purse = running;
    if (b.status !== 'open') running += Number(b.profit) || 0;
    const pick = pickLabel(b);
    const status = { open: 'Open', won: 'Won', lost: 'Lost', push: 'Push' }[b.status] || b.status;
    rows.push([
      { text: fmtDate(b.createdAt) },            // Bet Date
      { text: b.gameName },                      // Game
      { text: b.sportsbook },                    // Sportsbook
      { text: TYPE_LABEL[b.type] || b.type },    // Bet Type
      { text: pick },                            // Bet
      { text: `${b.sportsbook} ${TYPE_LABEL[b.type] || b.type} ${pick} @ ${b.odds}` }, // Description
      { num: Number(b.odds) },                   // Odds
      { num: round2(b.amount) },                 // Bet Size (stake)
      { num: round2(purse) },                    // Purse (bankroll)
      { text: status },                          // Status
      { num: b.status === 'open' ? null : round2(b.profit) }, // Profit / Loss
      { text: fmtDate(b.settledAt) },            // Settled Date
    ]);
  }
  return rows;
}

function sheetXml(rows, headers) {
  const headerRow = `<row>${headers.map((h) => textCell(h, true)).join('')}</row>`;
  const body = rows
    .map((r) => `<row>${r.map((c) => ('text' in c ? textCell(c.text) : numCell(c.num))).join('')}</row>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${headerRow}${body}</sheetData></worksheet>`;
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
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" applyFont="1"/></cellXfs>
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
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0, 6); // flags
    lh.writeUInt16LE(0, 8); // method = store
    lh.writeUInt16LE(0, 10); // mod time
    lh.writeUInt16LE(0, 12); // mod date
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(body.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28); // extra length
    local.push(lh, nameBuf, body);

    const start = offset;
    offset += 30 + nameBuf.length + body.length;

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4); // version made by
    ch.writeUInt16LE(20, 6); // version needed
    ch.writeUInt16LE(0, 8); // flags
    ch.writeUInt16LE(0, 10); // method
    ch.writeUInt16LE(0, 12); // time
    ch.writeUInt16LE(0, 14); // date
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(body.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30); // extra
    ch.writeUInt16LE(0, 32); // comment
    ch.writeUInt16LE(0, 34); // disk start
    ch.writeUInt16LE(0, 36); // internal attrs
    ch.writeUInt32LE(0, 38); // external attrs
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

const HEADERS = [
  'Bet Date', 'Game', 'Sportsbook', 'Bet Type', 'Bet', 'Description',
  'Odds', 'Bet Size', 'Purse', 'Status', 'Profit / Loss', 'Settled Date',
];

export function buildXlsx(bets, opening) {
  const rows = buildRows(bets, opening);
  const parts = {
    ...PARTS,
    'xl/worksheets/sheet1.xml': sheetXml(rows, HEADERS),
  };
  const entries = Object.entries(parts).map(([name, data]) => ({ name, data }));
  return zipStore(entries);
}
