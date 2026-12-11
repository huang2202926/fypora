function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildExportHtml({
  title = '未命名',
  body = '',
  fontStack = '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif',
  fontSize = 16,
  measure = 860
} = {}) {
  const safeFontSize = Number.isFinite(Number(fontSize)) ? Number(fontSize) : 16;
  const safeMeasure = Number.isFinite(Number(measure)) ? Number(measure) : 860;
  const safeFontStack = String(fontStack || 'sans-serif');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#ffffff;--text:#24292f;--muted:#57606a;--surface:#f6f8fa;--border:#e5e7eb;--accent:#2563eb;--hljs-kw:#8c4f82;--hljs-str:#4f745b;--hljs-num:#a35f25;--hljs-fn:#386c87;--hljs-cmt:#6e7781}
@media (prefers-color-scheme:dark){:root{--bg:#1e1e1e;--text:#e5e7eb;--muted:#9ca3af;--surface:#26282c;--border:#333840;--accent:#60a5fa;--hljs-kw:#c084fc;--hljs-str:#86efac;--hljs-num:#fdba74;--hljs-fn:#7dd3fc;--hljs-cmt:#8b949e}}
*{box-sizing:border-box}
body{max-width:${safeMeasure}px;margin:52px auto;padding:0 28px;font:${safeFontSize}px/1.75 ${safeFontStack};color:var(--text);background:var(--bg)}
h1,h2,h3,h4,h5,h6{line-height:1.32;margin:1.35em 0 .55em}
h1,h2{padding-bottom:.25em;border-bottom:1px solid var(--border)}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
pre{overflow:auto;padding:16px 18px;border:1px solid var(--border);border-radius:8px;background:var(--surface);font:13.5px/1.65 "Cascadia Mono",Consolas,monospace}
code{font-family:"Cascadia Mono",Consolas,monospace;background:var(--surface);padding:.12em .35em;border-radius:4px;font-size:.9em}
pre code{background:transparent;padding:0;font-size:inherit}
.hljs-keyword,.hljs-selector-tag,.hljs-literal{color:var(--hljs-kw)}
.hljs-string,.hljs-attr{color:var(--hljs-str)}
.hljs-number,.hljs-symbol{color:var(--hljs-num)}
.hljs-title,.hljs-function{color:var(--hljs-fn)}
.hljs-comment,.hljs-quote{color:var(--hljs-cmt);font-style:italic}
blockquote{margin:1em 0;padding:.2em 0 .2em 16px;border-left:3px solid var(--accent);color:var(--muted)}
table{border-collapse:collapse;width:100%;margin:1em 0}
th,td{border:1px solid var(--border);padding:8px 12px;text-align:left}
th{background:var(--surface)}
img{max-width:100%;height:auto;border-radius:6px}
.mermaid-block{margin:1.2em 0;text-align:center;overflow-x:auto}
.mermaid-block svg{max-width:100%;height:auto}
hr{border:none;border-top:1px solid var(--border);margin:1.8em 0}
.task-list-item{list-style:none}
.task-list-item input{margin:0 .5em 0 -1.3em;accent-color:var(--accent)}
@media print{body{max-width:none;margin:0;padding:12mm 14mm}pre,blockquote,table,img{break-inside:avoid}}
</style>
</head>
<body>
${body}
</body>
</html>`;
}
