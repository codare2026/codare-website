// 後台內文的「表格編輯器」：像試算表一樣點格子打字，存回文章時自動寫成 Markdown 表格。
// CdTable.attach(cm, wrap)：讓游標在表格裡時出現「編輯這個表格」按鈕，並把從 Excel／Google 試算表／Word 貼上的表格自動轉好。
// CdTable.open(cm)：游標在表格裡就編輯那個表格，不然插入新表格。
(() => {
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach((c) => c != null && c !== false && el.append(c.nodeType ? c : document.createTextNode(String(c))));
    return el;
  };

  /* ---------- Markdown ⇄ cells ---------- */
  const SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  const splitRow = (line) => {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
    const cells = [];
    let cur = "";
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
      if (s[i] === "|") { cells.push(cur); cur = ""; continue; }
      cur += s[i];
    }
    cells.push(cur);
    return cells.map((c) => c.trim().replace(/<br\s*\/?>/gi, "\n"));
  };
  const alignOf = (c) => { c = c.trim(); const l = c.startsWith(":"), r = c.endsWith(":"); return l && r ? "center" : r ? "right" : l ? "left" : ""; };
  const parseMd = (lines) => {
    const rows = lines.filter((_, i) => i !== 1).map(splitRow);
    const align = splitRow(lines[1]).map(alignOf);
    return { rows, align };
  };
  const cellMd = (s) => String(s || "").trim().replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
  const toMd = ({ rows, align }) => {
    const n = Math.max(...rows.map((r) => r.length));
    const line = (r) => "| " + Array.from({ length: n }, (_, i) => cellMd(r[i])).join(" | ") + " |";
    const sep = "| " + Array.from({ length: n }, (_, i) => ({ left: ":---", right: "---:", center: ":---:" }[align[i]] || "---")).join(" | ") + " |";
    return [line(rows[0]), sep, ...rows.slice(1).map(line)].join("\n");
  };

  // the table block around the cursor, or null
  const tableAt = (cm) => {
    const isRow = (n) => n >= 0 && n < cm.lineCount() && cm.getLine(n).includes("|") && cm.getLine(n).trim() !== "";
    let at = cm.getCursor().line;
    if (!isRow(at)) return null;
    let from = at, to = at;
    while (isRow(from - 1)) from--;
    while (isRow(to + 1)) to++;
    const lines = [];
    for (let i = from; i <= to; i++) lines.push(cm.getLine(i));
    if (lines.length < 2 || !SEP.test(lines[1])) return null;
    return { from, to, lines };
  };

  /* ---------- clipboard: Excel / Google 試算表 / Word ---------- */
  const fromHtml = (html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const tables = doc.querySelectorAll("table");
    if (tables.length !== 1) return null;
    const t = tables[0];
    const outside = doc.body.textContent.replace(t.textContent, "").trim();
    const rows = [...t.rows].map((tr) => [...tr.cells].flatMap((td) => {
      const text = td.innerText !== undefined && td.innerText !== "" ? td.innerText : td.textContent;
      const v = text.replace(/ /g, " ").replace(/\n{2,}/g, "\n").trim();
      return Array.from({ length: td.colSpan || 1 }, (_, i) => (i ? "" : v));
    })).filter((r) => r.some((c) => c));
    return rows.length ? { rows, alone: !outside } : null;
  };
  const fromTsv = (text) => {
    const rows = [];
    let row = [], cur = "", q = false;
    const s = text.replace(/\r\n/g, "\n").replace(/\n$/, "");
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) {
        if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"' && cur === "") q = true;
      else if (ch === "\t") { row.push(cur); cur = ""; }
      else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
      else cur += ch;
    }
    row.push(cur); rows.push(row);
    return rows.map((r) => r.map((c) => c.trim()));
  };
  const clipRows = (e) => {
    const dt = e.clipboardData;
    if (!dt) return null;
    const html = dt.getData("text/html");
    if (html && /<table/i.test(html)) { const t = fromHtml(html); if (t) return t; }
    const text = dt.getData("text/plain");
    if (text && text.includes("\t")) return { rows: fromTsv(text), alone: true, tsv: true };
    return null;
  };

  /* ---------- the editor window ---------- */
  const open = (cm, opts = {}) => {
    const found = tableAt(cm);
    let model = found ? parseMd(found.lines)
      : opts.rows ? { rows: opts.rows, align: [] }
      : { rows: [["", "", ""], ["", "", ""], ["", "", ""]], align: [] };
    const width = () => Math.max(1, ...model.rows.map((r) => r.length));
    model.rows = model.rows.map((r) => Array.from({ length: width() }, (_, i) => r[i] || ""));

    const grid = h("table", { class: "tb-grid" });
    const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); cm.focus(); };
    const read = () => { model.rows = [...grid.tBodies[0].rows].map((tr) => [...tr.querySelectorAll("textarea")].map((t) => t.value)); };
    const grow = (t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; };
    const focusCell = (r, c) => { const t = grid.tBodies[0].rows[r]?.querySelectorAll("textarea")[c]; if (t) { t.focus(); t.select(); } };

    const pasteInto = (r0, c0, rows) => {
      read();
      rows.forEach((row, i) => row.forEach((v, j) => {
        const r = r0 + i, c = c0 + j;
        while (model.rows.length <= r) model.rows.push(Array(width()).fill(""));
        if (c >= width()) model.rows.forEach((x) => { while (x.length <= c) x.push(""); });
        model.rows[r][c] = v;
      }));
      draw();
    };

    const draw = () => {
      const n = width();
      const tools = h("tr", { class: "tb-tools" }, h("th"),
        Array.from({ length: n }, (_, c) => h("th", {},
          h("button", { type: "button", class: "tb-mini", title: "往左移", disabled: c === 0, onclick: () => { read(); model.rows.forEach((r) => r.splice(c - 1, 2, r[c], r[c - 1])); [model.align[c - 1], model.align[c]] = [model.align[c], model.align[c - 1]]; draw(); } }, "←"),
          h("button", { type: "button", class: "tb-mini", title: "往右移", disabled: c === n - 1, onclick: () => { read(); model.rows.forEach((r) => r.splice(c, 2, r[c + 1], r[c])); [model.align[c], model.align[c + 1]] = [model.align[c + 1], model.align[c]]; draw(); } }, "→"),
          h("button", { type: "button", class: "tb-mini is-danger", title: "刪除這一欄", disabled: n === 1, onclick: () => { read(); if (model.rows.some((r) => r[c].trim()) && !confirm(`刪除第 ${c + 1} 欄？`)) return; model.rows.forEach((r) => r.splice(c, 1)); model.align.splice(c, 1); draw(); } }, "✕"))));
      const body = h("tbody", {}, model.rows.map((row, r) => h("tr", { class: r === 0 ? "is-head" : "" },
        h("th", { class: "tb-rowtools" },
          r === 0 ? h("span", { class: "tb-tag" }, "標題列")
            : [
              h("button", { type: "button", class: "tb-mini", title: "往上移", disabled: r === 1, onclick: () => { read(); [model.rows[r - 1], model.rows[r]] = [model.rows[r], model.rows[r - 1]]; draw(); } }, "↑"),
              h("button", { type: "button", class: "tb-mini", title: "往下移", disabled: r === model.rows.length - 1, onclick: () => { read(); [model.rows[r + 1], model.rows[r]] = [model.rows[r], model.rows[r + 1]]; draw(); } }, "↓"),
              h("button", { type: "button", class: "tb-mini is-danger", title: "刪除這一列", disabled: model.rows.length <= 2, onclick: () => { read(); if (model.rows[r].some((x) => x.trim()) && !confirm("刪除這一列？")) return; model.rows.splice(r, 1); draw(); } }, "✕"),
            ]),
        row.map((v, c) => {
          const t = h("textarea", { rows: 1, placeholder: r === 0 ? `標題 ${c + 1}` : "", "aria-label": `第 ${r + 1} 列第 ${c + 1} 欄` });
          t.value = v;
          t.addEventListener("input", () => grow(t));
          t.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              if (r === model.rows.length - 1) { read(); model.rows.push(Array(width()).fill("")); draw(); }
              focusCell(r + 1, c);
            }
          });
          t.addEventListener("paste", (e) => {
            const clip = clipRows(e);
            if (!clip || (clip.rows.length < 2 && clip.rows[0].length < 2)) return;
            e.preventDefault();
            pasteInto(r, c, clip.rows);
          });
          return h("td", {}, t);
        }))));
      grid.replaceChildren(h("thead", {}, tools), body);
      requestAnimationFrame(() => grid.querySelectorAll("textarea").forEach(grow));
    };

    const done = () => {
      read();
      // drop rows that are completely empty (but keep the header)
      model.rows = model.rows.filter((r, i) => i === 0 || r.some((x) => x.trim()));
      if (model.rows.length < 2) model.rows.push(Array(width()).fill(""));
      if (!model.rows[0].some((x) => x.trim())) { if (!confirm("標題列是空的，網站上表格最上面會是一排空白。還是要放進文章嗎？")) return; }
      const md = toMd(model);
      if (found) {
        cm.replaceRange(md, { line: found.from, ch: 0 }, { line: found.to, ch: cm.getLine(found.to).length });
      } else {
        const cur = cm.getCursor();
        const lineText = cm.getLine(cur.line);
        const before = lineText.trim() ? "\n\n" : cur.line > 0 && cm.getLine(cur.line - 1).trim() ? "\n" : "";
        const pos = lineText.trim() ? { line: cur.line, ch: lineText.length } : cur;
        cm.replaceRange(`${before}${md}\n\n`, pos);
      }
      close();
    };
    const removeTable = () => {
      if (!confirm("把這個表格從文章裡刪掉？")) return;
      const end = found.to + 1 < cm.lineCount() ? { line: found.to + 1, ch: 0 } : { line: found.to, ch: cm.getLine(found.to).length };
      cm.replaceRange("", { line: found.from, ch: 0 }, end);
      close();
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };

    const overlay = h("div", { class: "tb-overlay", onmousedown: (e) => { if (e.target === overlay) close(); } },
      h("div", { class: "tb-card", role: "dialog", "aria-modal": "true", "aria-label": found ? "編輯表格" : "插入表格" },
        h("div", { class: "tb-head" },
          h("h2", {}, found ? "編輯表格" : "插入表格"),
          h("button", { type: "button", class: "tb-x", title: "關閉", onclick: close }, "✕")),
        h("p", { class: "tb-help" },
          "點格子直接打字，按 Enter 跳到下一列，Tab 跳到右邊一格，Shift + Enter 在格子裡換行。",
          h("br"),
          "也可以從 Excel、Google 試算表或 Word 複製一整塊，點一個格子貼上，會自動填進去。"),
        h("div", { class: "tb-scroll" }, grid),
        h("div", { class: "tb-add" },
          h("button", { type: "button", class: "ad-btn", onclick: () => { read(); model.rows.push(Array(width()).fill("")); draw(); focusCell(model.rows.length - 1, 0); } }, "＋ 加一列"),
          h("button", { type: "button", class: "ad-btn", onclick: () => { read(); model.rows.forEach((r) => r.push("")); draw(); focusCell(0, width() - 1); } }, "＋ 加一欄")),
        h("div", { class: "tb-foot" },
          found ? h("button", { type: "button", class: "ad-btn is-danger", onclick: removeTable }, "刪除整個表格") : h("span"),
          h("div", { class: "tb-foot-r" },
            h("button", { type: "button", class: "ad-btn", onclick: close }, "取消"),
            h("button", { type: "button", class: "ad-btn ad-btn-primary", onclick: done }, found ? "更新表格" : "放進文章")))));
    document.body.append(overlay);
    document.addEventListener("keydown", onKey);
    draw();
    requestAnimationFrame(() => focusCell(0, 0));
  };

  /* ---------- hook into an EasyMDE editor ---------- */
  const attach = (cm, wrap) => {
    const btn = h("button", { type: "button", class: "tb-float", hidden: true, onclick: () => open(cm) }, "✏️ 用表格編輯器改這個表格");
    const box = wrap.querySelector(".EasyMDEContainer") || wrap;
    box.style.position = "relative";
    box.append(btn);
    const sync = () => {
      const t = tableAt(cm);
      btn.hidden = !t;
      if (t) {
        // sit just above the table's first line
        const top = cm.charCoords({ line: t.from, ch: 0 }, "local").top - cm.getScrollInfo().top;
        const cmTop = cm.getWrapperElement().offsetTop;
        btn.style.top = Math.max(cmTop + 4, cmTop + top - 30) + "px";
      }
    };
    cm.on("cursorActivity", sync);
    cm.on("scroll", sync);
    cm.on("paste", (_, e) => {
      if (tableAt(cm)) return;
      const clip = clipRows(e);
      if (!clip || !clip.alone || clip.rows.length < 2 || Math.max(...clip.rows.map((r) => r.length)) < 2) return;
      e.preventDefault();
      // open it in the table editor so they can check it before it goes in
      open(cm, { rows: clip.rows });
    });
  };

  window.CdTable = { open, attach, _toMd: toMd, _parseMd: parseMd, _fromTsv: fromTsv };
})();
