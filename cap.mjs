import { writeFileSync } from 'node:fs';
const base = 'https://overthecap.com';
async function get(url) {
  for (let n = 0; n < 3; n++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (response.ok) return await response.text();
      if (response.status === 403 || response.status === 429) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw Error('Unable to check ' + url);
}
function clean(s) {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/&#0?39;|&#8217;|&rsquo;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}
function cash(s) {
  const v = clean(s).replace(/[$,)]/g, '').replace('(', '-');
  if (!/^-?\d+$/.test(v)) throw Error('Unexpected figure ' + s.slice(0, 90));
  return Number(v);
}
const rows = (s) =>
  [
    ...s
      .split('<tbody>')[1]
      .split('</tbody>')[0]
      .matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs),
  ].map((m) => [...m[1].matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)].map((c) => c[1]));
const summary = await get(base + '/salary-cap-space');
const seasons = summary
  .split('class="salary-cap-space-container" id="season-')
  .slice(1)
  .map((chunk) => {
    const year = Number(chunk.slice(0, 4));
    const cap = cash(chunk.match(/Base Salary Cap: ([^<]+)/)[1]);
    const teams = rows(chunk).map(
      ([a, room, effective, count, active, dead]) => {
        const [, code, slug] = a.match(
          /team-link (\w+)" href="\/salary-cap\/([\w-]+)/,
        );
        return {
          code,
          slug,
          room: cash(room),
          effective: cash(effective),
          count: cash(count),
          active: cash(active),
          dead: cash(dead),
          players: [],
        };
      },
    );
    if (
      new Set(teams.map((t) => t.code)).size !== 32 ||
      cap < 200000000 ||
      !year
    )
      throw Error('Invalid season');
    return { year, cap, teams };
  });
if (seasons.length < 3 || seasons[1].year !== seasons[0].year + 1)
  throw Error('Missing seasons');
const key = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/(jr|sr|iii|ii|iv)$/, '');
const positions = new Map();
try {
  for (const p of Object.values(
    JSON.parse(await get('https://api.sleeper.app/v1/players/nfl')),
  )) {
    if (p.full_name && p.team && p.position)
      positions.set(p.team + key(p.full_name), p.position);
  }
} catch {
  console.warn('Positions unavailable');
}
for (const { slug, code } of seasons[0].teams) {
  const page = await get(base + '/salary-cap/' + slug);
  const future = [];
  for (const [,year,total,count] of page.matchAll(/id="y(\d{4})"[^]*?Total Cap Liabilities: ([^<]+)[^]*?Active Roster \((\d+) total/g)) {
    if (+year > seasons.at(-1).year && cash(total)>0) future.push({year:+year,total:cash(total),count:+count})
  }
  seasons[0].teams.find(t=>t.code===code).future=future;
  for (const { year, teams } of seasons) {
    const team = teams.find((t) => t.code === code);
    const table = page
      .split('id="y' + year + '"')[1]
      .split('class="salary-cap-table contracted-players"')[1];
    const expected = Number(
      page
        .split('id="y' + year + '"')[1]
        .match(/Active Roster \((\d+) total/)[1],
    );
    for (const cells of rows(table)) {
      const player = cells[0]?.match(
        /href="\/player\/[^/]+\/(\d+)\/?">([^<]+)/,
      );
      if (!player) continue;
      const name = clean(player[2]),
        hit = cash(cells[11]);
      const amount = (type) =>
        cash(
          cells[14]
            .split('class="' + type + '"')[1]
            .split('>')
            .slice(1)
            .join('>')
            .split('</div>')[0],
        );
      team.players.push({
        id: player[1],
        name,
        pos: positions.get(code + key(name)) || '',
        hit,
        cut: amount('cut'),
        trade: amount('trade'),
        restructure: amount('restructure'),
      });
    }
    if (
      team.players.length !== expected ||
      expected < 1 ||
      new Set(team.players.map((p) => p.id)).size !== expected
    )
      throw Error(
        code +
          ' ' +
          year +
          ' expected ' +
          expected +
          ' got ' +
          team.players.length,
      );
  }
  console.log(
    code,
    seasons.map((s) => s.teams.find((t) => t.code === code).players.length),
  );
  await new Promise((resolve) => setTimeout(resolve, 1100));
}
writeFileSync(
  process.argv[2] || 'cap.json',
  JSON.stringify({ checked: new Date().toISOString(), seasons }),
);
