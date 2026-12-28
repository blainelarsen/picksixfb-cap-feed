import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const urls = {
  order: 'https://www.drafttek.com/NFL-Trade-Value-Chart.asp',
  board: 'https://www.profootballnetwork.com/nfl-draft-hq/big-board',
  eligibility: 'https://consensusbigboard.com/going-back/',
  fans: 'https://www.thebigboard.gg/community',
};
const now = new Date().toISOString();
const old = existsSync('draft.json')
  ? JSON.parse(readFileSync('draft.json'))
  : {};
async function load(key) {
  const r = await fetch(urls[key], { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw Error(key + ' ' + r.status);
  const html = await r.text();
  assert.match(html, /2027/);
  return html;
}
const clean = (s) =>
  s
    .replace(/<[^>]*>|&nbsp;/g, ' ')
    .replace(/&#(?:39|x27);|’/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const normalize = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/(?:jr|sr|iii|ii|iv)$/, '');
async function order() {
  const s = await load('order');
  assert.match(s, /<title>2027 NFL Draft Trade Value Chart/i);
  const notes = new Map(
    [
      ...s.matchAll(
        /<tr class="dt-detail-row">\s*<td>(\d+)<\/td>\s*<td>(\d+)<\/td>\s*<td>(.*?)<\/td>/g,
      ),
    ].map(([, round, id, text]) => [
      +id,
      {
        round: +round,
        from: text.match(/\sg\s+([A-Z]{2,3})\b/)?.[1],
        owner: text.match(/^([A-Z]{2,3})\s+g /)?.[1],
        comp: /compensatory/i.test(text),
      },
    ]),
  );
  const cells = [
    ...s.matchAll(/<td class="TradeValueData[^"]*">(.*?)<\/td>/gs),
  ];
  assert.equal(cells.length % 7, 0);
  const picks = cells
    .flatMap(([_, cell], i) => {
      const value = clean(cell);
      if (!value) return [];
      const [, number, team] = value.match(/^(\d+)\s+([A-Z]+)$/);
      const round = (i % 7) + 1,
        info = notes.get(+number);
      if (info) {
        assert.equal(info.round, round);
        if (info.owner) assert.equal(team, info.owner);
      }
      return [
        {
          number: +number,
          team,
          round,
          from: info?.from,
          comp: info?.comp || Math.floor(i / 7) >= 32,
        },
      ];
    })
    .sort((a, b) => a.number - b.number);
  assert.ok(
    picks.length >= 220 &&
      picks.length <= 280 &&
      picks.every(
        (p, i) => p.number === i + 1 && (!i || p.round >= picks[i - 1].round),
      ),
  );
  assert.ok(picks.filter((p) => p.from).length > 30);
  for (let i = 1; i <= 7; i++)
    assert.ok(picks.filter((p) => p.round === i).length >= 28);
  return {
    checked: now,
    asOf: clean(s.match(/Most Recent Update:\s*<strong>([^<]+)/i)[1]),
    picks,
  };
}
async function board() {
  const html = await load('board'),
    tracker = await load('eligibility');
  assert.match(html, /<title[^>]*>2027 NFL Draft Big Board/);
  const excluded = new Set();
  for (const id of ['returning', 'transferring']) {
    const section = tracker
      .split('id="' + id + '"')[1]
      .split('<tbody>')[1]
      .split('</tbody>')[0];
    for (const m of section.matchAll(/<tr><td>(.*?)<small>/g))
      excluded.add(normalize(m[1]));
  }
  assert.ok(excluded.size > 100);
  const data = [...html.matchAll(/self\.__next_f\.push\(\[1,(".*?")\]\)/g)]
    .map((m) => JSON.parse(m[1]))
    .join('');
  const start = data.indexOf('"rows":[{"id"');
  const list = JSON.parse(
    data.slice(start + 7, data.indexOf(']', data.lastIndexOf('"adp":')) + 1),
  );
  const players = list
    .filter((p) => !excluded.has(normalize(p.name)))
    .map(({ name, school, position, adp, rank }) => ({
      name,
      school,
      position,
      rank,
      adp: typeof adp === 'number' ? adp : undefined,
    }));
  assert.ok(
    players.length >= 265 &&
      players.every(
        (p, i) =>
          p.name &&
          p.school &&
          p.position &&
          p.rank > 0 &&
          (!i || players[i - 1].rank < p.rank),
      ),
  );
  assert.equal(
    new Set(players.map((p) => p.name + '|' + p.school)).size,
    players.length,
  );
  return {
    checked: now,
    adpDate: data.match(/"adpAsOf":"([\d-]+)"/)[1],
    players,
  };
}
async function fans() {
  const s = await load('fans');
  assert.match(s, /first three selections/);
  const leaders = Object.fromEntries(
    [
      ...s.matchAll(
        /<tr data-team="([A-Z]+)"><td>.*?<\/td><td><a href="\/prospects\/2027\/[^"]+">([^<]+)<\/a>.*?<\/td><td>([\d,]+)(?: of ([\d,]+))? picks<\/td>/g,
      ),
    ].map(([, team, name, count, total]) => [
      team,
      {
        name: clean(name),
        count: +count.replaceAll(',', ''),
        total: total ? +total.replaceAll(',', '') : undefined,
      },
    ]),
  );
  assert.ok(
    Object.keys(leaders).length >= 25 &&
      Object.values(leaders).every(
        (x) => x.count > 0 && (!x.total || x.count <= x.total),
      ),
  );
  return { checked: now, leaders };
}
const result = { year: 2027 };
for (const fn of [order, board, fans]) {
  try {
    result[fn.name] = await fn();
  } catch (e) {
    process.exitCode = 1;
    console.error(fn.name, String(e).slice(0, 180));
    result[fn.name] = old[fn.name];
  }
  assert.ok(result[fn.name]);
}
assert.ok(result.board.players.length >= result.order.picks.length);
console.log(
  result.order.asOf,
  result.order.picks.length,
  result.board.players.length,
  Object.keys(result.fans.leaders).length,
);
writeFileSync('draft.json', JSON.stringify(result));
