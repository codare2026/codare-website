// 後台內容 ⇄ 網站檔案。由部署流程（.github/workflows/deploy.yml）在建置前執行：
//
//   node scripts/content.mjs import   第一次：資料庫還是空的，就把 repo 裡現有的文章、團隊、花絮、
//                                     跑馬燈、活動、合作夥伴搬進 Supabase（之後在 /admin/ 編輯）。
//   node scripts/content.mjs pull     每次部署：把 Supabase 裡的最新內容寫回 src/ 的檔案，Eleventy 再照常建置。
//
// 需要 SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY；沒有的話什麼都不做，網站就用 repo 裡的檔案建置。
// 抓資料失敗時也不會動到任何檔案。
import { readdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";
import yaml from "js-yaml";

const root = new URL("..", import.meta.url).pathname;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const mode = process.argv[2];

const COLLECTIONS = { articles: "src/articles", events: "src/events", team: "src/team", resources: "src/resources" };
const DOCS = { announcements: "src/_data/announcements.json", promo: "src/_data/promo.json", partners: "src/_data/partners.json" };

if (!url || !key) {
  console.log(`content ${mode}: no Supabase key, using the files in the repo`);
  process.exit(0);
}

const api = async (pathname, init = {}) => {
  const res = await fetch(`${url}/rest/v1/${pathname}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 || init.method === "POST" ? null : res.json();
};

// YAML dates come back as Date objects: keep date-only values as YYYY-MM-DD, the rest as ISO
const plain = (v) => {
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
};

const mdFiles = async (dir) => (await readdir(path.join(root, dir))).filter((f) => f.endsWith(".md"));

async function importContent() {
  for (const [collection, dir] of Object.entries(COLLECTIONS)) {
    const existing = await api(`cms_entries?select=slug&collection=eq.${collection}&limit=1`);
    if (existing.length) { console.log(`import ${collection}: already in Supabase, skipped`); continue; }
    const rows = [];
    for (const file of await mdFiles(dir)) {
      const { data, content } = matter(await readFile(path.join(root, dir, file), "utf8"));
      rows.push({ collection, slug: file.replace(/\.md$/, ""), data: plain(data), body: content.replace(/^\n+/, "") });
    }
    if (rows.length) await api("cms_entries", { method: "POST", body: JSON.stringify(rows), headers: { Prefer: "return=minimal" } });
    console.log(`import ${collection}: ${rows.length} entries`);
  }
  for (const [docKey, file] of Object.entries(DOCS)) {
    const existing = await api(`cms_docs?select=key&key=eq.${docKey}`);
    if (existing.length) { console.log(`import ${docKey}: already in Supabase, skipped`); continue; }
    const data = JSON.parse(await readFile(path.join(root, file), "utf8"));
    await api("cms_docs", { method: "POST", body: JSON.stringify({ key: docKey, data }), headers: { Prefer: "return=minimal" } });
    console.log(`import ${docKey}: done`);
  }
}

async function pullContent() {
  const entries = await api("cms_entries?select=collection,slug,data,body&order=slug");
  const docs = await api("cms_docs?select=key,data");
  for (const [collection, dir] of Object.entries(COLLECTIONS)) {
    const rows = entries.filter((e) => e.collection === collection);
    if (!rows.length) { console.log(`pull ${collection}: nothing in Supabase, keeping repo files`); continue; }
    for (const f of await mdFiles(dir)) await unlink(path.join(root, dir, f));
    for (const r of rows) {
      const front = yaml.dump(r.data, { lineWidth: -1, noRefs: true });
      await writeFile(path.join(root, dir, `${r.slug}.md`), `---\n${front}---\n${r.body || ""}`);
    }
    console.log(`pull ${collection}: ${rows.length} entries`);
  }
  for (const d of docs) {
    if (!DOCS[d.key]) continue;
    await writeFile(path.join(root, DOCS[d.key]), JSON.stringify(d.data, null, 2) + "\n");
    console.log(`pull ${d.key}: done`);
  }
}

try {
  if (mode === "import") await importContent();
  else if (mode === "pull") await pullContent();
  else throw new Error("use: node scripts/content.mjs import|pull");
} catch (err) {
  console.log(`::warning title=content ${mode} failed::${String(err.message || err).replace(/\s+/g, " ")}`);
  process.exit(0); // never block the deploy; the site then builds from the repo files
}
