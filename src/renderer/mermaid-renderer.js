const MAX_CACHE_ENTRIES = 120;
const svgCache = new Map();
let mermaidPromise = null;
let renderQueue = Promise.resolve();
let renderSequence = 0;

async function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((mod) => mod.default ?? mod);
  }
  return mermaidPromise;
}

function cleanupOrphanMermaidNodes(id) {
  if (typeof document === 'undefined' || !id) return;
  document.getElementById(id)?.remove();
  document.getElementById(`d${id}`)?.remove();
}

function writeCache(key, svg) {
  if (svgCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = svgCache.keys().next().value;
    if (oldestKey !== undefined) {
      svgCache.delete(oldestKey);
    }
  }
  svgCache.set(key, svg);
}

export function clearMermaidCache() {
  svgCache.clear();
}

export function renderMermaidSvg(source, { theme = 'light', renderer = null } = {}) {
  const trimmed = String(source ?? '').trim();
  if (!trimmed) {
    return Promise.resolve({ ok: false, error: '空图表内容' });
  }

  const resolvedTheme = theme === 'dark' ? 'dark' : 'light';
  const cacheKey = `${resolvedTheme}\0${trimmed}`;
  const cached = svgCache.get(cacheKey);
  if (cached) {
    return Promise.resolve({ ok: true, svg: cached });
  }

  const task = async () => {
    const again = svgCache.get(cacheKey);
    if (again) {
      return { ok: true, svg: again };
    }

    renderSequence += 1;
    const diagramId = `fucktypora-mermaid-${renderSequence}`;

    try {
      let svg = '';
      if (typeof renderer === 'function') {
        const result = await renderer(trimmed, resolvedTheme);
        svg = typeof result === 'string' ? result : String(result?.svg ?? '');
      } else {
        const mermaid = await loadMermaid();
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: resolvedTheme === 'dark' ? 'dark' : 'default',
          flowchart: {
            htmlLabels: true,
            useMaxWidth: true,
            curve: 'basis'
          },
          fontFamily:
            '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'
        });
        const rendered = await mermaid.render(diagramId, trimmed);
        svg = typeof rendered === 'string' ? rendered : String(rendered?.svg ?? '');
      }

      if (!svg || !/<svg\b/iu.test(svg)) {
        return { ok: false, error: 'Mermaid 未生成有效的 SVG 图形' };
      }

      writeCache(cacheKey, svg);
      return { ok: true, svg };
    } catch (error) {
      return {
        ok: false,
        error: String(error?.message || error || 'Mermaid 语法或渲染错误')
      };
    } finally {
      cleanupOrphanMermaidNodes(diagramId);
    }
  };

  const queued = renderQueue.then(task, task);
  renderQueue = queued.catch(() => {});
  return queued;
}

export async function hydrateMermaidInHtml(
  html,
  { theme = 'light', renderer = null } = {}
) {
  const sourceHtml = String(html ?? '');
  if (!sourceHtml.includes('mermaid-block') || typeof document === 'undefined') {
    return sourceHtml;
  }

  const container = document.createElement('div');
  container.innerHTML = sourceHtml;
  const blocks = [...container.querySelectorAll('.mermaid-block:not(.is-rendered)')];
  if (!blocks.length) {
    return sourceHtml;
  }

  for (const block of blocks) {
    const source =
      block.querySelector('.mermaid-source code')?.textContent ??
      block.textContent ??
      '';
    const result = await renderMermaidSvg(source, { theme, renderer });
    if (result.ok) {
      block.innerHTML = result.svg;
      block.classList.add('is-rendered');
    }
  }

  return container.innerHTML;
}
