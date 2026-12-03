// Lists pilot sign-ups from /bevakning/ (D1, newest first). Personal data: read it here, don't copy it elsewhere.
// Usage: bun scripts/pilots.ts
const p = Bun.spawnSync(["bunx", "wrangler", "d1", "execute", "talarlistan", "--remote", "--json", "--command",
  "SELECT at, name, org, email, watch, country FROM pilot ORDER BY at DESC"], { cwd: "worker", stdout: "pipe", stderr: "pipe" });
if (p.exitCode !== 0) throw new Error(p.stderr.toString().slice(-400));
const rows: any[] = JSON.parse(p.stdout.toString())[0]?.results ?? [];
if (!rows.length) console.log("No sign-ups yet.");
for (const r of rows) console.log(`${r.at.slice(0, 16).replace("T", " ")}  ${r.name}, ${r.org} <${r.email}> ${r.country}\n  ${r.watch.replace(/\s+/g, " ")}\n`);
