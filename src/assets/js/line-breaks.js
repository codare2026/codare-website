// 讓「按一次 Enter」就是新段落。
//
// 標準 Markdown 要空一行才算新段落，只換一行會被併成同一段；從 Claude 文件、Word、
// LINE 等地方複製貼上的文字，常常只有單一換行，條列符號也是「•」「・」這類字元，
// 結果整段擠在一起。這裡在轉成網頁前先整理：
//   1. 行首的 • ● ・ ‧ ▪ ◦ ■ 改成 Markdown 條列「- 」
//   2. 兩行之間只有單一換行時補一個空行，讓它們變成兩段
// 網站建置（eleventy.config.js）和後台預覽（admin.js）共用這一份。
// 不會動到的地方：表格（| 開頭）、程式碼區塊（``` 或 ~~~）、HTML（< 開頭）、
// 連續的條列項目、縮排的接續行、連續的引言（> 開頭）、行尾用 \ 或兩個空白刻意換行的地方。
{
const BULLET = /^(\s*)[•●・‧▪◦■]\s*/;
const isList = (l) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l);
const isTable = (l) => /^\s*\|/.test(l);
const isFence = (l) => /^\s*(?:```|~~~)/.test(l);
const isHtml = (l) => /^\s*</.test(l);
const isQuote = (l) => /^\s*>/.test(l);
const isIndented = (l) => /^(?: {2,}|\t)/.test(l);
const hardBreak = (l) => /(?:\\| {2,})$/.test(l);

globalThis.cdNormalizeLineBreaks = function normalizeLineBreaks(src) {
  const out = [];
  let fence = false;
  for (const raw of String(src).split("\n")) {
    if (isFence(raw)) { fence = !fence; out.push(raw); continue; }
    if (fence) { out.push(raw); continue; }
    const line = raw.replace(BULLET, "$1- ");
    const prev = out.length ? out[out.length - 1] : "";
    const keepTogether =
      !prev.trim() || !line.trim() ||
      isIndented(line) ||
      hardBreak(prev) ||
      isHtml(prev) || isHtml(line) ||
      (isTable(prev) && isTable(line)) ||
      (isQuote(prev) && isQuote(line)) ||
      ((isList(prev) || isIndented(prev)) && isList(line));
    if (!keepTogether) out.push("");
    out.push(line);
  }
  return out.join("\n");
};
}
