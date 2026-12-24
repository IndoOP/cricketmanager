import fs from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
const games = [];
for (const name of fs.readdirSync(dir)) {
  if (!name.endsWith('.json')) continue;
  const g = JSON.parse(fs.readFileSync(join(dir, name), 'utf8'));
  if ([2024, 2025, 2026].includes(Number(g.info.season))) games.push(g);
}
console.log('Season, games, first, RR, boundary %, dots %, PP, middle, death, wickets, toss %, chase %');
for (const year of new Set(games.map((g) => g.info.season))) {
  let n = 0,
    t = 0,
    c = 0,
    f = 0,
    b = 0,
    d = 0,
    w = 0,
    r = 0,
    p = [0, 0, 0],
    l = [0, 0, 0];
  for (const { info: i, innings: a } of games) {
    if (i.season !== year || !i.outcome.winner || i.outcome.method || a.length < 2 || a[1].target?.overs !== 20)
      continue;
    n++;
    t += i.toss.winner === i.outcome.winner;
    c += a[1].team === i.outcome.winner;
    for (const inn of a.slice(0, 2))
      for (const { over, deliveries } of inn.overs)
        for (const x of deliveries) {
          const j = over < 6 ? 0 : over < 15 ? 1 : 2,
            e = x.extras || {},
            u = x.runs;
          if (!e.wides && !e.noballs) l[j]++;
          p[j] += u.batter + (e.wides || 0) + (e.noballs || 0);
          if (inn === a[0]) f += u.total;
          r += u.total;
          d += !u.total;
          w += x.wickets?.filter((k) => k.kind !== 'retired hurt').length || 0;
          if (!u.non_boundary && [4, 6].includes(u.batter)) b += u.batter;
        }
  }
  const balls = l.reduce((a, b) => a + b);
  console.log(
    year,
    n,
    [
      f / n,
      (r * 6) / balls,
      (b * 100) / r,
      (d * 100) / balls,
      ...p.map((x, j) => (6 * x) / l[j]),
      w / (2 * n),
      (100 * t) / n,
      (100 * c) / n,
    ].map((v) => +v.toFixed(2)),
  );
}
