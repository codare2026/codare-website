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

if (!key.startsWith("eyJ") && !key.startsWith("sb_secret_")) {
  console.log("::warning title=sync-ports key::SUPABASE_SERVICE_ROLE_KEY does not look like a service_role key (it should start with eyJ)");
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
  // ::warning:: shows up as an annotation on the workflow run
  const body = (await res.text()).replace(/\s+/g, " ").slice(0, 300);
  console.log(`::warning title=sync-ports failed::Supabase answered ${res.status}: ${body}`);
  process.exit(1);
}
console.log(`sync-ports: ${ports.length} ports synced`);
