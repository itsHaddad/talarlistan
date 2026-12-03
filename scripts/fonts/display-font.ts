// Builds the display face, site/assets/fonts/talarlistan-serif-650.woff2, from Source Serif 4 (Adobe, SIL Open Font
// License 1.1): source-serif-4-latin-wght.woff2 beside this script is the Latin subset Google Fonts serves, with the
// weight axis (200-900) at the 60 pt optical size. Every heading on the site is set at 650, so the axis is pinned there
// (HarfBuzz's instancer, through subset-font): 48.8 KB becomes about 21 KB, with the same 231 characters and shapes.
// A modified font may not keep the Reserved Font Name "Source" (OFL condition 3), so the family is renamed; the
// copyright and licence entries stay, and OFL.txt sits beside the file on the site.
// Run: bun scripts/fonts/display-font.ts (Bun fetches the pinned packages on first run; the repo has no node_modules).
import subsetFont from "subset-font@2.10.0";
import { convert } from "fontverter@2.1.0";

const SRC = "scripts/fonts/source-serif-4-latin-wght.woff2", OUT = "site/assets/fonts/talarlistan-serif-650.woff2";
const FAMILY = "Talarlistan Serif", WEIGHT = 650;
// Every character the source has: all of the Basic Multilingual Plane is asked for, and HarfBuzz keeps what the font maps.
const text = Array.from({ length: 0x10000 }, (_, c) => (c >= 0xd800 && c < 0xe000 ? "" : String.fromCodePoint(c))).join("");

const src = Buffer.from(await Bun.file(SRC).arrayBuffer());
const ttf = Buffer.from(await subsetFont(src, text, { targetFormat: "truetype", variationAxes: { wght: WEIGHT }, preserveNameIds: [13, 14] }));

// The sfnt's tables by tag.
const tables = new Map<string, Buffer>();
for (let i = 0; i < ttf.readUInt16BE(4); i++) {
  const r = 12 + 16 * i;
  tables.set(ttf.toString("latin1", r, r + 4), ttf.subarray(ttf.readUInt32BE(r + 8), ttf.readUInt32BE(r + 8) + ttf.readUInt32BE(r + 12)));
}

// The name table with the family's names replaced (format 0: count records, then the strings).
const NAMES: Record<number, string> = { 1: FAMILY, 3: `${FAMILY} ${WEIGHT}`, 4: FAMILY, 6: `TalarlistanSerif-${WEIGHT}`, 16: FAMILY };
const name = tables.get("name")!;
if (name.readUInt16BE(0) !== 0) throw new Error("name table format " + name.readUInt16BE(0));
const count = name.readUInt16BE(2), at = name.readUInt16BE(4), records: Buffer[] = [], strings: Buffer[] = [];
let off = 0;
for (let i = 0; i < count; i++) {
  const r = 6 + 12 * i, [pid, eid, lid, nid, len, o] = [0, 2, 4, 6, 8, 10].map(k => name.readUInt16BE(r + k));
  const s = NAMES[nid] === undefined ? name.subarray(at + o, at + o + len)
    : pid === 1 ? Buffer.from(NAMES[nid], "latin1") : Buffer.from(NAMES[nid], "utf16le").swap16();
  const rec = Buffer.alloc(12);
  [pid, eid, lid, nid, s.length, off].forEach((v, k) => rec.writeUInt16BE(v, 2 * k));
  records.push(rec); strings.push(s); off += s.length;
}
const head = Buffer.alloc(6); head.writeUInt16BE(0, 0); head.writeUInt16BE(count, 2); head.writeUInt16BE(6 + 12 * count, 4);
tables.set("name", Buffer.concat([head, ...records, ...strings]));
// No renamed entry may still carry the old name (ASCII in both encodings once the zero bytes are dropped).
if (/Source Serif/.test(Buffer.concat(strings.filter((_, i) => ![0, 13, 14].includes(records[i].readUInt16BE(6)))).toString("latin1").replace(/\0/g, "")))
  throw new Error("a name entry still says Source Serif");

// The sfnt again: tables in tag order, each padded to 4 bytes, checksums and head.checkSumAdjustment recomputed.
const sum = (b: Buffer) => { let s = 0; const p = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0; return s; };
const tags = [...tables.keys()].sort(), n = tags.length, es = Math.floor(Math.log2(n)), sr = 2 ** es * 16;
const dir = Buffer.alloc(12 + 16 * n);
dir.writeUInt32BE(ttf.readUInt32BE(0), 0); dir.writeUInt16BE(n, 4); dir.writeUInt16BE(sr, 6); dir.writeUInt16BE(es, 8); dir.writeUInt16BE(n * 16 - sr, 10);
const parts: Buffer[] = [dir];
let pos = dir.length, headAt = 0;
tags.forEach((tag, i) => {
  let t = tables.get(tag)!;
  if (tag === "head") { t = Buffer.from(t); t.writeUInt32BE(0, 8); headAt = pos; }
  const r = 12 + 16 * i;
  dir.write(tag, r, "latin1"); dir.writeUInt32BE(sum(t), r + 4); dir.writeUInt32BE(pos, r + 8); dir.writeUInt32BE(t.length, r + 12);
  const pad = Buffer.alloc((4 - (t.length % 4)) % 4);
  parts.push(t, pad); pos += t.length + pad.length;
});
const font = Buffer.concat(parts);
font.writeUInt32BE((0xb1b0afba - sum(font)) >>> 0, headAt + 8);

const woff2 = Buffer.from(await convert(font, "woff2", "truetype"));
await Bun.write(OUT, woff2);
console.log(`${OUT}: ${woff2.length} bytes (source ${src.length}), ${FAMILY} at ${WEIGHT}`);
