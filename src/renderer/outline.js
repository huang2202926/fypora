function stripInlineMarkdown(value) {
  return String(value)
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/`+([^`]+)`+/gu, '$1')
    .replace(/<[^>]+>/gu, '')
    .replace(/[*_~]+/gu, '')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/\s+/gu, ' ')
    .trim();
}

export function buildHeadingId(text, occurrence = 0) {
  const normalized = stripInlineMarkdown(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '')
    .replace(/^-+|-+$/gu, '');
  const base = normalized || 'section';
  return occurrence > 0 ? `${base}-${occurrence + 1}` : base;
}

export function extractHeadings(source) {
  const headings = [];
  const occurrences = new Map();
  let fenceMarker = null;

  String(source ?? '')
    .split(/\r?\n/u)
    .forEach((line, index) => {
      const fenceMatch = /^ {0,3}(`{3,}|~{3,})/u.exec(line);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (fenceMarker === null) {
          fenceMarker = { character: marker[0], length: marker.length };
        } else if (
          marker[0] === fenceMarker.character &&
          marker.length >= fenceMarker.length
        ) {
          fenceMarker = null;
        }
        return;
      }

      if (fenceMarker !== null) {
        return;
      }

      const headingMatch = /^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/u.exec(line);
      if (!headingMatch) {
        return;
      }

      const rawText = headingMatch[2].replace(/[ \t]+#+[ \t]*$/u, '').trim();
      const text = stripInlineMarkdown(rawText);
      if (!text) {
        return;
      }

      const baseId = buildHeadingId(text);
      const occurrence = occurrences.get(baseId) ?? 0;
      occurrences.set(baseId, occurrence + 1);

      headings.push({
        level: headingMatch[1].length,
        text,
        line: index + 1,
        id: buildHeadingId(text, occurrence)
      });
    });

  return headings;
}

export function resolveHeadingAtLine(headings, line) {
  let current = null;

  for (const heading of headings) {
    if (heading.line > line) {
      break;
    }
    current = heading;
  }

  return current;
}
