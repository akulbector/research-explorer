import { feed } from "@/lib/modes";
import type { Mode } from "@/lib/types";
const mode = (process.argv[2] ?? "classics") as Mode;
const t = Date.now();
const r = await feed(mode, { cat: process.argv[3], sort: process.argv[4] });
console.log(`${mode}: ${r.papers.length} papers in ${((Date.now() - t) / 1000).toFixed(1)}s. ${r.info ?? ""} year=${r.year ?? ""}`);
for (const w of r.warnings) console.log("WARN", w);
for (const p of r.papers.slice(0, Number(process.argv[5] ?? 30)))
  console.log(`${(p.score ?? 0).toFixed(2)} [${p.category}] ${p.title.slice(0, 90)} (${p.year}, ${p.citations ?? "-"} cit${p.hf ? `, hf ${p.hf}` : ""}${p.bsky ? `, bsky ${p.bsky}` : ""})${p.note ? " — " + p.note.slice(0, 80) : ""}`);
