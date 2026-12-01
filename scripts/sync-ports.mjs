// Copy _site/ports.json into Supabase (public.ports) after each build, so the database knows
// which ports exist and how many questions each has. Runs in the deploy workflow.
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (a GitHub secret); skips quietly without them.
import { readFile } from "node:fs/promises";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.log("sync-ports: no SUPABASE_SERVICE_ROLE_KEY secret yet, skipping");
  process.exit(0);
}

const ports = JSON.parse(await readFile(new URL("../_site/ports.json", import.meta.url), "utf8"))
  .filter((p) => p.slug && p.ocean)
  .map((p) => ({ ...p, updated_at: new Date().toISOString() }));

const res = await fetch(`${url}/rest/v1/ports?on_conflict=slug`, {
  method: "POST",
  headers: {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal",
  },
  body: JSON.stringify(ports),
});
if (!res.ok) {
  console.error(`sync-ports: Supabase answered ${res.status}: ${await res.text()}`);
  process.exit(1);
}
console.log(`sync-ports: ${ports.length} ports synced`);
