// Wind power per kommun from Vindbrukskollen (Länsstyrelserna, open data): every project area with
// status, developer and permit decision, and turbine counts per status. Output: data/wind.json.
const B = "https://ext-geodata-nationella-visning.lansstyrelsen.se/arcgis/rest/services/LST/LST_Vindbrukskollen_vindkraftverk_projektomrade_karttjanst_EXT_visning/MapServer";

async function q(layer: number, params: Record<string, string>) {
  const u = new URL(`${B}/${layer}/query`);
  for (const [k, v] of Object.entries({ f: "json", returnGeometry: "false", ...params })) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error(`layer ${layer}: HTTP ${r.status}`);
  const j: any = await r.json();
  if (j.error) throw new Error(JSON.stringify(j.error));
  return j;
}

const date = (v: any) => (typeof v === "number" ? new Date(v).toISOString().slice(0, 10) : v ?? null);
const projects: any[] = [];
for (let offset = 0; ; offset += 1000) {
  const j = await q(2, { where: "1=1", outFields: "OMRID,PROJNAMN,Status,KOMKOD,LANSKOD,Akt_verk,PLAN_EFFEKT_TOT,INST_EFFEKT_TOT,ORGNAMN,ANS_INL,ANS_BESLUT,ANS_UTFALL,OVERKL_UTF,LAGAKRAFT,PDRIFT,UnderByggnation", resultOffset: String(offset), resultRecordCount: "1000", orderByFields: "OBJECTID" });
  projects.push(...j.features.map((f: any) => f.attributes));
  if (!j.exceededTransferLimit && j.features.length < 1000) break;
}
const turb = await q(0, {
  where: "1=1", groupByFieldsForStatistics: "KOMKOD,STATUS",
  outStatistics: JSON.stringify([{ statisticType: "count", onStatisticField: "OBJECTID", outStatisticFieldName: "n" }]),
});

const kom = (k: any) => String(k ?? "").padStart(4, "0");
const out: Record<string, { projects: any[]; turbines: Record<string, number> }> = {};
for (const p of projects) {
  const code = kom(p.KOMKOD);
  (out[code] ??= { projects: [], turbines: {} }).projects.push({
    id: p.OMRID, name: p.PROJNAMN, status: p.Status, developer: p.ORGNAMN, turbines: p.Akt_verk, mwPlanned: p.PLAN_EFFEKT_TOT, mwInstalled: p.INST_EFFEKT_TOT,
    applied: date(p.ANS_INL), decided: date(p.ANS_BESLUT), outcome: p.ANS_UTFALL, appeal: p.OVERKL_UTF, inForce: date(p.LAGAKRAFT),
  });
}
for (const f of turb.features) {
  const a = f.attributes; const code = kom(a.KOMKOD);
  (out[code] ??= { projects: [], turbines: {} }).turbines[a.STATUS ?? "okänd"] = a.n;
}
await Bun.write("data/wind.json", JSON.stringify(out));
const statuses: Record<string, number> = {}, outcomes: Record<string, number> = {};
for (const p of projects) { statuses[p.Status] = (statuses[p.Status] ?? 0) + 1; outcomes[p.ANS_UTFALL] = (outcomes[p.ANS_UTFALL] ?? 0) + 1; }
console.log(`${projects.length} projects in ${Object.keys(out).length} kommuner`, statuses, outcomes);
