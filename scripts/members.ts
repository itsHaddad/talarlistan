// Council members per kommun from Valmyndigheten's open files (2026 election, current members and
// their substitutes). Output: data/ledamoter.json keyed by the 4-digit kommun code.
// Source: https://www.val.se/valresultat-och-statistik/riksdags--region--och-kommunval/nuvarande-och-avgangna-ledamoter
const BASE = "https://resultat.val.se/filer/val2026/info/";

async function csv(name: string): Promise<Record<string, string>[]> {
  const path = `data/raw/val2026-${name}.csv`;
  let file = Bun.file(path);
  if (!(await file.exists()) || process.argv.includes("--refresh")) {
    const r = await fetch(BASE + name + ".csv");
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    await Bun.write(path, await r.arrayBuffer());
    file = Bun.file(path);
  }
  const lines = (await file.text()).replace(/^﻿/, "").split(/\r\n|\r|\n/).filter(Boolean).slice(1); // first line is a stamp
  const head = lines[0].split(";");
  return lines.slice(1).map(l => Object.fromEntries(l.split(";").map((v, i) => [head[i], v.trim()])));
}

type Person = { name: string; party: string; partyName: string; role: "ledamot" | "ersättare" };
const by: Record<string, { kommun: string; people: Map<string, Person> }> = {};
const add = (code: string, kommun: string, p: Person) => {
  const k = (by[code] ??= { kommun, people: new Map() });
  const key = p.name.toLowerCase() + "|" + p.party;
  const prev = k.people.get(key);
  if (!prev || (prev.role !== "ledamot" && p.role === "ledamot")) k.people.set(key, p);
};

for (const r of await csv("nuvarande_ledamoter")) {
  if (r.Valtyp !== "KF") continue;
  add(r["Länskod"] + r.Kommunkod, r.Kommun, { name: `${r["Ledamot förnamn"]} ${r["Ledamot efternamn"]}`.replace(/\s+/g, " ").trim(), party: r["Partiförkortning"], partyName: r.Partibeteckning, role: "ledamot" });
}
for (const r of await csv("ledamoter_och_ersattare_utokad")) {
  if (r.Valtyp !== "KF" || !r["Namn ersättare"]) continue;
  add(r["Länskod"] + r.Kommunkod, r.Kommun, { name: r["Namn ersättare"].replace(/\s+/g, " ").trim(), party: r["Partiförkortning"], partyName: r.Partibeteckning, role: "ersättare" });
}
const out = Object.fromEntries(Object.entries(by).sort().map(([c, v]) => [c, { kommun: v.kommun, people: [...v.people.values()] }]));
await Bun.write("data/ledamoter.json", JSON.stringify(out));
const n = Object.values(out).reduce((s, v) => s + v.people.length, 0);
console.log(`kommuner ${Object.keys(out).length}, people ${n}, ledamöter ${Object.values(out).reduce((s, v) => s + v.people.filter(p => p.role === "ledamot").length, 0)}`);
console.log("Lund:", out["1281"]?.people.slice(0, 3));
