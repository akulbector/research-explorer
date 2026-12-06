// Add liked papers from the command line: bun scripts/add.ts <link-or-id> [...]
// Uses DB_SCHEMA if set (research_explorer for production), otherwise the dev schema.
import { schema, setReaction, upsertPaper } from "@/lib/db";
import { placePaper } from "@/lib/place";
import { resolveLink } from "@/lib/resolve";

console.log(`schema: ${schema}`);
for (const link of process.argv.slice(2)) {
  try {
    const p = await resolveLink(link);
    await upsertPaper(p);
    await setReaction(p.key, 1, "link");
    const pl = await placePaper(p);
    console.log(`added ${p.title} -> ${pl.category ?? "no category"} (${pl.why})`);
  } catch (e) {
    console.log(`${link}: ${e instanceof Error ? e.message : e}`);
  }
}
