import { EleventyHtmlBasePlugin } from "@11ty/eleventy";
import { buildSchema } from "./lib/schema.js";
import "./src/assets/js/line-breaks.js"; // defines globalThis.cdNormalizeLineBreaks

export default function (eleventyConfig) {
  // GitHub Pages project sites live under /<repo>/ — the HTML base plugin
  // rewrites every root-relative URL with this prefix at build time.
  eleventyConfig.addPlugin(EleventyHtmlBasePlugin);

  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy({ "src/robots.txt": "robots.txt" });
  // Custom domain for GitHub Pages
  eleventyConfig.addPassthroughCopy({ "src/CNAME": "CNAME" });

  // Content collections (newest first). Drafts stay out of the public site.
  // Articles dated in the future are scheduled and wait until that time.
  const published = (item) => !item.data.draft;
  const byNewest = (a, b) => b.date - a.date;
  eleventyConfig.addCollection("articlesAll", (api) =>
    api.getFilteredByGlob("src/articles/*.md").sort(byNewest)
  );
  eleventyConfig.addCollection("articles", (api) =>
    api.getFilteredByGlob("src/articles/*.md").filter((item) => published(item) && item.date <= new Date()).sort(byNewest)
  );
  eleventyConfig.addCollection("events", (api) =>
    api.getFilteredByGlob("src/events/*.md").filter(published).sort(byNewest)
  );
  eleventyConfig.addCollection("resources", (api) =>
    api.getFilteredByGlob("src/resources/*.md").filter((item) => published(item) && item.date <= new Date()).sort(byNewest)
  );
  eleventyConfig.addCollection("team", (api) =>
    api.getFilteredByGlob("src/team/*.md").sort((a, b) => (a.data.order || 99) - (b.data.order || 99))
  );

  eleventyConfig.addGlobalData("year", new Date().getFullYear());

  // **粗體** next to Chinese text. Standard Markdown won't close "**重點：**後面的字" (a full-width
  // colon before the ** and a Chinese character right after), so the stars showed on the page.
  // When the character on the other side is Chinese/Japanese text or full-width punctuation,
  // a * run may also open or close.
  const CJK = /[⺀-⿿　-〿぀-ヿ㄀-ㇿ㐀-䶿一-鿿豈-﫿︰-﹏＀-￯]/;
  const isSpace = (ch) => !ch || /\s/.test(ch);
  // One Enter = a new paragraph, and • ・ bullets pasted from other apps become a real list
  eleventyConfig.amendLibrary("md", (md) => {
    if (md.__lineBreaks) return;
    md.__lineBreaks = true;
    md.core.ruler.after("normalize", "line_breaks", (state) => { state.src = globalThis.cdNormalizeLineBreaks(state.src); });
  });
  eleventyConfig.amendLibrary("md", (md) => {
    const State = md.inline.State.prototype;
    if (State.__cjkBold) return;
    State.__cjkBold = true;
    const scan = State.scanDelims;
    State.scanDelims = function (start, canSplitWord) {
      const res = scan.call(this, start, canSplitWord);
      if (this.src.charCodeAt(start) !== 0x2A) return res;
      const before = start > 0 ? this.src[start - 1] : "";
      const after = this.src[start + res.length] || "";
      if (!res.can_close && !isSpace(before) && (CJK.test(after) || CJK.test(before))) res.can_close = true;
      if (!res.can_open && !isSpace(after) && (CJK.test(before) || CJK.test(after))) res.can_open = true;
      return res;
    };
  });

  // Wrap article tables so wide ones scroll sideways on phones instead of breaking the layout
  eleventyConfig.addTransform("wrapTables", (content, outputPath) =>
    outputPath && outputPath.endsWith(".html")
      ? content.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, "</table></div>")
      : content
  );

  // An Instagram post / Reel link on a line of its own in an article becomes the post itself.
  // Instagram's script is only fetched when a post comes near the screen, so pages stay fast.
  const IG_LINE = /<p>\s*(?:<a [^>]*href="([^"]+)"[^>]*>[^<]*<\/a>|(https?:\/\/(?:www\.)?instagram\.com\/[^\s<]+))\s*<\/p>/g;
  const igCanonical = (url = "") => {
    const m = String(url).match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)/);
    return m ? `https://www.instagram.com/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/` : "";
  };
  eleventyConfig.addTransform("instagramEmbeds", (content, outputPath) => {
    if (!outputPath || !outputPath.endsWith(".html") || outputPath.includes("/admin/")) return content;
    let found = false;
    const out = content.replace(IG_LINE, (line, href, bare) => {
      const ig = igCanonical((href || bare || "").replace(/&amp;/g, "&"));
      if (!ig) return line;
      found = true;
      return `<figure class="ig-embed"><blockquote class="instagram-media" data-instgrm-permalink="${ig}?utm_source=ig_embed" data-instgrm-version="14"><a href="${ig}" target="_blank" rel="noopener">在 Instagram 上看這則貼文 →</a></blockquote></figure>`;
    });
    if (!found || out.includes("instagram.com/embed.js")) return out;
    const loader = `<script>(()=>{const s=document.querySelectorAll(".ig-embed");if(!s.length)return;const go=()=>{if(window.__ig)return;window.__ig=1;const e=document.createElement("script");e.async=true;e.src="https://www.instagram.com/embed.js";document.body.appendChild(e)};if(!("IntersectionObserver" in window))return go();const o=new IntersectionObserver((x)=>{if(x.some((i)=>i.isIntersecting)){o.disconnect();go()}},{rootMargin:"600px"});s.forEach((n)=>o.observe(n))})();</script>`;
    return out.replace("</body>", loader + "</body>");
  });

  // Filters
  // Dates are shown in Taiwan time, whatever timezone the build runs in
  const taipeiFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" });
  const taipeiDay = (d) => taipeiFormat.format(new Date(d));
  eleventyConfig.addFilter("dateDot", (d) => taipeiDay(d).replaceAll("-", "."));
  eleventyConfig.addFilter("dateIso", (d) => new Date(d).toISOString());
  eleventyConfig.addFilter("where", (arr = [], key, value) =>
    arr.filter((item) => (item.data ? item.data[key] : item[key]) === value)
  );
  eleventyConfig.addFilter("findBy", (arr = [], key, value) =>
    arr.find((item) => (item.data ? item.data[key] : item[key]) === value)
  );
  eleventyConfig.addFilter("exclude", (arr = [], url) => arr.filter((item) => item.url !== url));
  eleventyConfig.addFilter("limit", (arr = [], n) => arr.slice(0, n));
  eleventyConfig.addFilter("readingMinutes", (html = "") => {
    const text = String(html).replace(/<[^>]+>/g, "").replace(/\s+/g, "");
    return Math.max(1, Math.round(text.length / 400));
  });
  eleventyConfig.addFilter("plain", (html = "") => String(html).replace(/<[^>]+>/g, "").trim());
  eleventyConfig.addFilter("jsonify", (v) => JSON.stringify(v));
  // Ocean map: an article's port name (falls back to a shortened title) and the NEW badge
  eleventyConfig.addFilter("portName", (item) => {
    const name = item.data.port_name && item.data.port_name.trim();
    if (name) return name;
    const title = String(item.data.title || "").trim();
    return title.length > 10 ? title.slice(0, 10) + "…" : title;
  });
  // The next port in the same ocean (oldest to newest, wrapping round); null if it's the only one
  // Ocean page map: spread `count` ports evenly along the coast line and pull each label out to sea.
  // Returns map-pixel and percentage positions for the dot, the label and the leader line.
  eleventyConfig.addFilter("harborPorts", (h, count) => {
    const [vx, vy, vw, vh] = h.view;
    const pts = h.coast;
    const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    const total = lens.reduce((a, b) => a + b, 0);
    const at = (dist) => {
      for (let i = 0; i < lens.length; i++) {
        if (dist <= lens[i] || i === lens.length - 1) {
          const k = lens[i] ? Math.min(1, dist / lens[i]) : 0;
          return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k];
        }
        dist -= lens[i];
      }
      return pts[0];
    };
    const pct = (x, y) => ({ px: ((x - vx) / vw) * 100, py: ((y - vy) / vh) * 100 });
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const ports = [];
    for (let i = 0; i < count; i++) {
      const [x, y] = at((total * (i + 0.5)) / count);
      const dx = h.sea[0] - x, dy = h.sea[1] - y, n = Math.hypot(dx, dy) || 1;
      const reach = Math.min(n * 0.85, (i % 2 ? 110 : 62) * (vw / 400));
      const lx = clamp(x + (dx / n) * reach, vx + vw * 0.16, vx + vw * 0.84);
      const ly = clamp(y + (dy / n) * reach, vy + vh * 0.12, vy + vh * 0.88);
      const dot = pct(x, y), tag = pct(lx, ly);
      ports.push({ x, y, lx, ly, dx: dot.px, dy: dot.py, tx: tag.px, ty: tag.py });
    }
    return { ports, line: pts.map((p) => p.join(",")).join(" ") };
  });

  eleventyConfig.addFilter("nextPort", (items = [], url, topic) => {
    const sameOcean = items.filter((i) => i.data.topic === topic).sort((x, y) => x.date - y.date);
    if (sameOcean.length < 2) return null;
    const at = sameOcean.findIndex((i) => i.url === url);
    return sameOcean[(at + 1) % sameOcean.length];
  });
  // YouTube video id from any common link form (watch?v=, youtu.be/, shorts/, embed/)
  eleventyConfig.addFilter("youtubeId", (url = "") => {
    const m = String(url || "").match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
    return m ? m[1] : "";
  });
  // Instagram post / Reel address in its canonical form, or "" when the link isn't one
  eleventyConfig.addFilter("igPermalink", (url = "") => {
    const m = String(url || "").match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)/);
    return m ? `https://www.instagram.com/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/` : "";
  });
  eleventyConfig.addFilter("anyInstagram", (items = []) => (items || []).some((m) => m && !m.video && /instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\//.test(m.link || "")));
  // A list field that may still be one sentence joined by 「、」 (older team entries)
  eleventyConfig.addFilter("toList", (v) =>
    (Array.isArray(v) ? v : String(v || "").split(/[、\n]/)).map((x) => String(x).trim()).filter(Boolean)
  );
  eleventyConfig.addFilter("isNew", (date, days = 14) => Date.now() - new Date(date) < days * 86400000);
  // schema.org JSON-LD for the page (see lib/schema.js)
  eleventyConfig.addFilter("schema", (ctx, site, pages, topics, team) => buildSchema(ctx, site, pages, topics.topics, team));
  // Switched-on promotions that use a given spot ("banner" or "popup"); dates are checked in the browser
  eleventyConfig.addFilter("promosFor", (items = [], spot) => items.filter((p) => p.enabled && p[spot] && p.title));

  // Admin dashboard: plain summaries of content, embedded as JSON in /admin/
  eleventyConfig.addFilter("adminEntries", (items = []) =>
    items.map((i) => ({
      slug: i.page.fileSlug,
      title: i.data.title || i.data.name,
      date: i.date,
      url: i.url || null,
      draft: !!i.data.draft,
      featured: !!i.data.featured,
      cover: !!i.data.cover,
      seo: !!i.data.seo_description,
      placeholder: /待補/.test(i.rawInput || ""),
    }))
  );
  eleventyConfig.addFilter("scriptJson", (v) => JSON.stringify(v).replace(/</g, "\\u003c"));

  return {
    dir: { input: "src", includes: "_includes", data: "_data", output: "_site" },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    pathPrefix: process.env.PATH_PREFIX || "/",
  };
}
