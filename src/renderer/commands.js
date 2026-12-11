function focusEditor(view) {
  view.focus();
}

export function wrapSelection(view, marker, placeholder) {
  if (!view || !marker) return false;

  const selection = view.state.selection.main;
  const source = view.state.doc.toString();
  const selectedText = view.state.sliceDoc(selection.from, selection.to);
  const openStart = selection.from - marker.length;
  const closeStart = selection.to;
  const hasWrappingMarkers =
    openStart >= 0 &&
    source.slice(openStart, selection.from) === marker &&
    source.slice(closeStart, closeStart + marker.length) === marker;

  let changes;
  let anchor;
  let head;

  if (hasWrappingMarkers) {
    changes = [
      { from: openStart, to: selection.from },
      { from: closeStart, to: closeStart + marker.length }
    ];
    anchor = openStart;
    head = selection.to - marker.length;
  } else {
    const content = selectedText || placeholder || '文字';
    changes = {
      from: selection.from,
      to: selection.to,
      insert: `${marker}${content}${marker}`
    };
    anchor = selection.from + marker.length;
    head = anchor + content.length;
  }

  view.dispatch({
    changes,
    selection: { anchor, head },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function insertLink(view) {
  if (!view) return false;

  const selection = view.state.selection.main;
  const selectedText = view.state.sliceDoc(selection.from, selection.to);
  const label = selectedText || '文字';
  const url = 'https://';
  const inserted = `[${label}](${url})`;
  const labelStart = selection.from + 1;
  const urlStart = labelStart + label.length + 2;

  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: inserted },
    selection: { anchor: urlStart, head: urlStart + url.length },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function toggleTaskAtCursor(view) {
  if (!view) return false;

  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const taskPattern = /^(\s*)([-*+])\s+\[([ xX])\]\s+/;
  const listPattern = /^(\s*)([-*+])\s+/;
  let replacement;

  if (taskPattern.test(line.text)) {
    replacement = line.text.replace(taskPattern, (match, indent, bullet, state) => {
      return `${indent}${bullet} [${state.toLowerCase() === 'x' ? ' ' : 'x'}] `;
    });
  } else if (listPattern.test(line.text)) {
    replacement = line.text.replace(listPattern, (match, indent, bullet) => {
      return `${indent}${bullet} [ ] `;
    });
  } else {
    replacement = `- [ ] ${line.text}`;
  }

  view.dispatch({
    changes: { from: line.from, to: line.to, insert: replacement },
    selection: { anchor: line.from + replacement.length },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function jumpToLine(view, lineNumber) {
  if (!view) return;

  const requested = Number.isFinite(Number(lineNumber)) ? Math.trunc(Number(lineNumber)) : 1;
  const safeLine = Math.min(Math.max(requested, 1), view.state.doc.lines);
  const line = view.state.doc.line(safeLine);

  view.dispatch({
    selection: { anchor: line.from },
    effects: view.constructor.scrollIntoView(line.from, { y: 'center' })
  });
  focusEditor(view);
}

function selectedLineRange(view) {
  const { from, to } = view.state.selection.main;
  const startLine = view.state.doc.lineAt(from).number;
  const endPos = to > from && view.state.doc.lineAt(to).from === to ? to - 1 : to;
  const endLine = view.state.doc.lineAt(endPos).number;
  return { startLine, endLine };
}

function mapSelectedLines(view, transform) {
  const { startLine, endLine } = selectedLineRange(view);
  const lines = [];
  for (let number = startLine; number <= endLine; number += 1) {
    lines.push(view.state.doc.line(number));
  }
  const updated = transform(lines);
  if (!updated) return false;

  const firstFrom = lines[0].from;
  const lastTo = lines[lines.length - 1].to;
  const insert = updated.join('\n');
  const nextAnchor = firstFrom + insert.length;

  view.dispatch({
    changes: { from: firstFrom, to: lastTo, insert },
    selection: { anchor: nextAnchor },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function setHeadingLevel(view, level) {
  if (!view) return false;
  const safeLevel = Math.max(0, Math.min(6, Math.trunc(Number(level) || 0)));
  const { startLine, endLine } = selectedLineRange(view);
  const firstLine = view.state.doc.line(startLine);
  const currentMatch = firstLine.text.match(/^ {0,3}(#{1,6})\s+/);
  const currentLevel = currentMatch ? currentMatch[1].length : 0;
  const targetLevel = safeLevel > 0 && currentLevel === safeLevel ? 0 : safeLevel;
  const prefix = targetLevel > 0 ? `${'#'.repeat(targetLevel)} ` : '';

  const changes = [];
  for (let number = startLine; number <= endLine; number += 1) {
    const line = view.state.doc.line(number);
    const existing = line.text.match(/^ {0,3}#{1,6}\s+/);
    const replaceLen = existing ? existing[0].length : 0;
    changes.push({ from: line.from, to: line.from + replaceLen, insert: prefix });
  }

  const head = view.state.selection.main.head;
  const lineAtHead = view.state.doc.lineAt(head);
  const existingHead = lineAtHead.text.match(/^ {0,3}#{1,6}\s+/);
  const delta = prefix.length - (existingHead ? existingHead[0].length : 0);
  const minCursor = lineAtHead.from + prefix.length;

  view.dispatch({
    changes,
    selection: { anchor: Math.max(minCursor, head + delta) },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function toggleBlockquote(view) {
  if (!view) return false;
  return mapSelectedLines(view, (lines) => {
    const allQuoted = lines.every((line) => /^\s*> ?/.test(line.text));
    return lines.map((line) =>
      allQuoted
        ? line.text.replace(/^(\s*)> ?/, '$1')
        : line.text.trim()
          ? `> ${line.text}`
          : '>'
    );
  });
}

export function toggleList(view, ordered = false) {
  if (!view) return false;
  const pattern = ordered ? /^(\s*)\d+[.)]\s+/ : /^(\s*)[-*+]\s+(?:\[[ xX]\]\s+)?/;
  return mapSelectedLines(view, (lines) => {
    const nonEmpty = lines.filter((line) => line.text.trim() !== '');
    const target = nonEmpty.length ? nonEmpty : lines;
    const allMatched = target.every((line) => pattern.test(line.text));
    let index = 1;
    return lines.map((line) => {
      if (allMatched) {
        return line.text.replace(pattern, '$1');
      }
      if (!line.text.trim() && lines.length > 1) return line.text;
      const stripped = line.text.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '$1');
      const indentMatch = stripped.match(/^(\s*)(.*)$/);
      const indent = indentMatch ? indentMatch[1] : '';
      const body = indentMatch ? indentMatch[2] : stripped;
      const marker = ordered ? `${index++}. ` : '- ';
      return `${indent}${marker}${body}`;
    });
  });
}

export function insertCodeBlock(view) {
  if (!view) return false;
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const line = view.state.doc.lineAt(from);
  const needsLeadingNewline = from > line.from ? '\n' : '';
  const body = selected || '';
  const insert = `${needsLeadingNewline}\`\`\`\n${body}\n\`\`\`\n`;
  const cursorOffset = needsLeadingNewline.length + 4 + body.length;

  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + cursorOffset },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function insertTable(view) {
  if (!view) return false;
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc;
  const before = from > 0 ? doc.sliceString(from - 1, from) : '\n';
  const prefix = from === 0 || before === '\n' ? '' : '\n\n';
  const template = '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |\n';
  const insert = `${prefix}${template}`;
  const headerStart = from + prefix.length + 2;

  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: headerStart, head: headerStart + 3 },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function insertLineBelow(view) {
  if (!view) return false;
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  view.dispatch({
    changes: { from: line.to, to: line.to, insert: '\n' },
    selection: { anchor: line.to + 1 },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function selectCurrentLine(view) {
  if (!view) return false;
  const { from, to } = view.state.selection.main;
  const startLine = view.state.doc.lineAt(from);
  const endLine = view.state.doc.lineAt(to);
  const nextLine =
    to === endLine.to && endLine.number < view.state.doc.lines
      ? view.state.doc.line(endLine.number + 1)
      : endLine;

  view.dispatch({
    selection: { anchor: startLine.from, head: nextLine.to },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function clearInlineFormatting(view) {
  if (!view) return false;
  const { from, to } = view.state.selection.main;
  let targetFrom = from;
  let targetTo = to;

  if (from === to) {
    const line = view.state.doc.lineAt(from);
    targetFrom = line.from;
    targetTo = line.to;
  } else {
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const marker of ['**', '~~', '*', '`']) {
        const before = targetFrom - marker.length;
        if (
          before >= 0 &&
          view.state.sliceDoc(before, targetFrom) === marker &&
          view.state.sliceDoc(targetTo, targetTo + marker.length) === marker
        ) {
          targetFrom = before;
          targetTo += marker.length;
          expanded = true;
          break;
        }
      }
    }
  }

  const text = view.state.sliceDoc(targetFrom, targetTo);
  const cleaned = text
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1');

  if (cleaned === text) return false;
  view.dispatch({
    changes: { from: targetFrom, to: targetTo, insert: cleaned },
    selection:
      from === to
        ? { anchor: Math.min(targetFrom + cleaned.length, from) }
        : { anchor: targetFrom, head: targetFrom + cleaned.length },
    scrollIntoView: true
  });
  focusEditor(view);
  return true;
}

export function indentLines(view, outdent = false) {
  if (!view) return false;
  const { startLine, endLine } = selectedLineRange(view);
  const changes = [];
  let firstDelta = 0;

  for (let number = startLine; number <= endLine; number += 1) {
    const line = view.state.doc.line(number);
    if (outdent) {
      const match = line.text.match(/^(?:\t| {1,2})/);
      if (match) {
        changes.push({ from: line.from, to: line.from + match[0].length, insert: '' });
        if (number === startLine) firstDelta = -match[0].length;
      }
    } else {
      changes.push({ from: line.from, to: line.from, insert: '  ' });
      if (number === startLine) firstDelta = 2;
    }
  }

  if (!changes.length) return true;
  const selection = view.state.selection.main;
  const startLineFrom = view.state.doc.line(startLine).from;
  const nextAnchor = Math.max(startLineFrom, selection.anchor + firstDelta);
  const nextHead =
    selection.anchor === selection.head
      ? nextAnchor
      : Math.max(startLineFrom, selection.head + firstDelta);

  view.dispatch({
    changes,
    selection: { anchor: nextAnchor, head: nextHead },
    scrollIntoView: true
  });
  return true;
}
