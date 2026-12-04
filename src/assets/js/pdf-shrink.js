/* Makes a big PDF smaller in the browser before it is uploaded (admin only).
 *
 * Text, shapes and fonts are left exactly as they are, so the text stays sharp
 * and can still be selected. Only the pictures change:
 *   1. the same picture stored many times (Canva repeats it on every page)
 *      is kept once and shared;
 *   2. photos are saved again as good-quality JPEG, and pictures wider than a
 *      page needs (MAX px) are made smaller.
 * A picture is only replaced when the new one is clearly smaller.
 *
 * window.shrinkPdf(file, { target, onProgress }) → Promise<Blob | null>
 * (null when the PDF can't be read, e.g. it has a password)
 */
(() => {
  const LIB = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";
  // tried in order until the file is below the target
  const LEVELS = [
    { max: 2400, q: 0.85 },
    { max: 1800, q: 0.78 },
    { max: 1400, q: 0.7 },
  ];

  let libPromise;
  const loadLib = () => libPromise || (libPromise = new Promise((ok, fail) => {
    if (window.PDFLib) return ok(window.PDFLib);
    const s = document.createElement("script");
    s.src = LIB;
    s.onload = () => ok(window.PDFLib);
    s.onerror = () => { libPromise = null; fail(new Error("壓縮工具載入失敗，請檢查網路再試一次")); };
    document.head.appendChild(s);
  }));

  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  const sha = async (bytes) => hex(await crypto.subtle.digest("SHA-1", bytes));
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const inflate = (bytes) => pipe(bytes, new DecompressionStream("deflate"));
  const deflate = (bytes) => pipe(bytes, new CompressionStream("deflate"));
  const toBlob = (c, type, q) => new Promise((ok) => c.toBlob(ok, type, q));
  // lets the page update the progress text; not a timer, so it stays fast when the tab is in the background
  const pause = () => new Promise((ok) => { const m = new MessageChannel(); m.port1.onmessage = () => ok(); m.port2.postMessage(0); });

  // undoes the PNG row filters some PDFs use on top of Flate
  const unpredict = (data, colors, columns) => {
    const bpp = colors, row = colors * columns, rows = Math.floor(data.length / (row + 1));
    const out = new Uint8Array(rows * row);
    for (let y = 0; y < rows; y++) {
      const type = data[y * (row + 1)], src = y * (row + 1) + 1, dst = y * row, up = dst - row;
      for (let x = 0; x < row; x++) {
        const a = x >= bpp ? out[dst + x - bpp] : 0, b = y ? out[up + x] : 0, c = x >= bpp && y ? out[up + x - bpp] : 0;
        let v = data[src + x];
        if (type === 1) v += a;
        else if (type === 2) v += b;
        else if (type === 3) v += (a + b) >> 1;
        else if (type === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        out[dst + x] = v;
      }
    }
    return out;
  };

  async function shrinkPdf(file, { target = 25 * 1024 * 1024, onProgress = () => {} } = {}) {
    const L = await loadLib();
    const { PDFDocument, PDFName, PDFRawStream, PDFDict, PDFArray, PDFRef, PDFNumber } = L;
    const original = new Uint8Array(await file.arrayBuffer());
    let best = null;

    for (const level of LEVELS) {
      onProgress("讀取 PDF…");
      let doc;
      try { doc = await PDFDocument.load(original, { updateMetadata: false }); } catch (e) { return null; }
      const ctx = doc.context;
      const N = (s) => PDFName.of(s);
      const num = (d, k) => { const v = d.lookup(N(k)); return v instanceof PDFNumber ? v.asNumber() : null; };
      const name = (v) => (v instanceof PDFName ? v.asString().slice(1) : null);

      // every picture in the file
      const images = [];
      for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
        if (obj instanceof PDFRawStream && name(obj.dict.get(N("Subtype"))) === "Image") images.push([ref, obj]);
      }
      const masks = new Set();
      for (const [, obj] of images) { const m = obj.dict.get(N("SMask")); if (m instanceof PDFRef) masks.add(m); }

      // 1. the same picture stored again → keep one
      onProgress("找出重複的圖片…");
      const same = new Map(); // duplicate ref → the one kept
      const byKey = new Map();
      // what a picture is, ignoring where its parts are stored (copies often point to their own copy of the colour profile)
      const canonCache = new Map();
      const canon = async (v, depth = 0) => {
        if (depth > 6) return "…";
        if (v instanceof PDFRef) {
          if (same.has(v)) v = same.get(v);
          if (canonCache.has(v)) return canonCache.get(v);
          const o = ctx.lookup(v);
          const c = o instanceof PDFRawStream ? "S(" + (await sha(o.contents)) + (await canon(o.dict, depth + 1)) + ")" : await canon(o, depth + 1);
          canonCache.set(v, c);
          return c;
        }
        if (v instanceof PDFArray) { const out = []; for (let i = 0; i < v.size(); i++) out.push(await canon(v.get(i), depth + 1)); return "[" + out.join(",") + "]"; }
        if (v instanceof PDFDict) {
          const out = [];
          for (const [k, x] of v.entries()) if (k.asString() !== "/Length") out.push(k.asString() + "=" + (await canon(x, depth + 1)));
          return "{" + out.sort().join(";") + "}";
        }
        return String(v);
      };
      const keyOf = async (obj) => (await sha(obj.contents)) + (await canon(obj.dict));
      for (const pass of [true, false]) { // masks first, so pictures sharing a mask look the same
        for (const [ref, obj] of images) {
          if (masks.has(ref) !== pass) continue;
          const key = await keyOf(obj);
          if (byKey.has(key)) same.set(ref, byKey.get(key)); else byKey.set(key, ref);
        }
      }
      if (same.size) {
        const fix = (o) => {
          if (o instanceof PDFDict) { for (const [k, v] of o.entries()) { if (v instanceof PDFRef && same.has(v)) o.set(k, same.get(v)); else fix(v); } }
          else if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) { const v = o.get(i); if (v instanceof PDFRef && same.has(v)) o.set(i, same.get(v)); else fix(v); } }
          else if (o && o.dict instanceof PDFDict) fix(o.dict);
        };
        for (const [, obj] of ctx.enumerateIndirectObjects()) fix(obj);
        fix(ctx.trailerInfo.Root);
        for (const ref of same.keys()) ctx.delete(ref);
        // drop what nothing points to any more (the extra colour profiles of the copies)
        const reach = new Set();
        const walk = (o) => {
          if (o instanceof PDFRef) { if (reach.has(o)) return; reach.add(o); walk(ctx.lookup(o)); }
          else if (o instanceof PDFDict) { for (const [, v] of o.entries()) walk(v); }
          else if (o instanceof PDFArray) { for (let k = 0; k < o.size(); k++) walk(o.get(k)); }
          else if (o && o.dict instanceof PDFDict) walk(o.dict);
        };
        walk(ctx.trailerInfo.Root); walk(ctx.trailerInfo.Info);
        if (reach.size > 10) for (const [ref] of ctx.enumerateIndirectObjects()) if (!reach.has(ref)) ctx.delete(ref);
      }
      console.log("shrinkPdf: pictures", images.length, "copies merged", same.size);

      // 2. save the pictures again, smaller
      const left = images.filter(([ref]) => !same.has(ref) && ctx.lookup(ref));
      const canvas = document.createElement("canvas");
      const g = canvas.getContext("2d", { willReadFrequently: true });
      let i = 0;
      for (const [ref, obj] of left) {
        i++;
        if (i % 4 === 0) { onProgress(`壓縮圖片 ${i} / ${left.length}…`); await pause(); }
        try {
          const d = obj.dict;
          const w = num(d, "Width"), hgt = num(d, "Height");
          if (!w || !hgt || num(d, "BitsPerComponent") !== 8 || d.get(N("Decode")) || d.get(N("ImageMask"))) continue;
          if (obj.contents.length < 40 * 1024) continue; // small already
          let filter = d.lookup(N("Filter"));
          if (filter instanceof PDFArray) filter = filter.size() === 1 ? filter.lookup(0) : null;
          filter = name(filter);
          // colour channels: 1 grey, 3 colour; anything else (print colours, palettes) is left alone
          let cs = d.lookup(N("ColorSpace")), ch = null;
          if (name(cs) === "DeviceRGB") ch = 3; else if (name(cs) === "DeviceGray") ch = 1;
          else if (cs instanceof PDFArray && name(cs.lookup(0)) === "ICCBased") { const icc = cs.lookup(1); ch = icc && icc.dict ? num(icc.dict, "N") : null; }
          const isMask = masks.has(ref);
          if (isMask) ch = 1;
          if (ch !== 1 && ch !== 3) continue;

          // a mask with "Matte" must keep the picture's exact size
          const sm = d.lookup(N("SMask"));
          const fixedSize = !!(sm && sm.dict && sm.dict.get(N("Matte")));
          const scale = fixedSize || (isMask && d.get(N("Matte"))) ? 1 : Math.min(1, level.max / Math.max(w, hgt));
          const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(hgt * scale));
          let source;
          if (filter === "DCTDecode") {
            if (isMask) continue;
            source = await createImageBitmap(new Blob([obj.contents], { type: "image/jpeg" }));
          } else if (filter === "FlateDecode") {
            let raw = await inflate(obj.contents);
            const parms = d.lookup(N("DecodeParms"));
            const pred = parms instanceof PDFDict ? num(parms, "Predictor") : null;
            if (pred && pred >= 10) raw = unpredict(raw, num(parms, "Colors") || ch, num(parms, "Columns") || w);
            else if (pred && pred !== 1) continue;
            if (raw.length < w * hgt * ch) continue;
            const px = new ImageData(w, hgt);
            for (let p = 0, s = 0; p < w * hgt; p++, s += ch) {
              const o = p * 4;
              px.data[o] = raw[s]; px.data[o + 1] = raw[s + (ch === 3 ? 1 : 0)]; px.data[o + 2] = raw[s + (ch === 3 ? 2 : 0)]; px.data[o + 3] = 255;
            }
            source = await createImageBitmap(px);
          } else continue;

          canvas.width = W; canvas.height = H;
          g.imageSmoothingQuality = "high";
          g.drawImage(source, 0, 0, W, H);
          source.close && source.close();

          let bytes, dict;
          if (isMask) {
            // see-through edges stay lossless, only made smaller when too big
            if (scale === 1) continue;
            const rgba = g.getImageData(0, 0, W, H).data, grey = new Uint8Array(W * H);
            for (let p = 0; p < grey.length; p++) grey[p] = rgba[p * 4];
            bytes = await deflate(grey);
            dict = { Type: "XObject", Subtype: "Image", Width: W, Height: H, ColorSpace: "DeviceGray", BitsPerComponent: 8, Filter: "FlateDecode" };
          } else {
            const blob = await toBlob(canvas, "image/jpeg", level.q);
            if (!blob) continue;
            bytes = new Uint8Array(await blob.arrayBuffer());
            dict = { Type: "XObject", Subtype: "Image", Width: W, Height: H, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode" };
          }
          if (bytes.length > obj.contents.length * 0.85) continue; // not worth it
          const out = PDFRawStream.of(ctx.obj(dict), bytes);
          for (const k of ["SMask", "Interpolate", "Intent"]) { const v = d.get(N(k)); if (v) out.dict.set(N(k), v); }
          ctx.assign(ref, out);
        } catch (e) { /* leave this picture as it was */ }
      }

      onProgress("存檔中…");
      await pause();
      const saved = await doc.save({ useObjectStreams: true, addDefaultPage: false });
      const blob = new Blob([saved], { type: "application/pdf" });
      if (!best || blob.size < best.size) best = blob;
      if (blob.size <= target) break;
    }
    return best && best.size < file.size ? best : null;
  }

  window.shrinkPdf = shrinkPdf;
})();
