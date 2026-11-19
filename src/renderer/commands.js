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
    selection: selectedText
      ? { anchor: urlStart, head: urlStart + url.length }
      : { anchor: labelStart, head: labelStart + label.length },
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
