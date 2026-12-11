import { HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';

export const editorHighlightRules = Object.freeze([
  {
    label: 'prose',
    tag: [tags.variableName, tags.labelName],
    color: 'var(--text)'
  },
  {
    label: 'heading',
    tag: tags.heading,
    color: 'var(--text)',
    fontWeight: '700'
  },
  {
    label: 'strong',
    tag: tags.strong,
    color: 'var(--text)',
    fontWeight: '700'
  },
  {
    label: 'emphasis',
    tag: tags.emphasis,
    color: 'var(--text-soft)',
    fontStyle: 'italic'
  },
  {
    label: 'link',
    tag: [tags.link, tags.url],
    color: 'var(--accent)'
  },
  {
    label: 'marker',
    tag: [
      tags.processingInstruction,
      tags.contentSeparator,
      tags.punctuation,
      tags.meta
    ],
    color: 'var(--faint)'
  },
  {
    label: 'monospace',
    tag: tags.monospace,
    color: 'var(--text)',
    background: 'var(--inline-code)',
    borderRadius: '3px'
  },
  {
    label: 'comment',
    tag: tags.comment,
    color: 'var(--muted)',
    fontStyle: 'italic'
  },
  {
    label: 'quote',
    tag: tags.quote,
    color: 'var(--blockquote)'
  },
  {
    label: 'code-keyword',
    tag: [
      tags.keyword,
      tags.definitionKeyword,
      tags.controlKeyword,
      tags.operatorKeyword,
      tags.modifier
    ],
    color: 'var(--accent)'
  },
  {
    label: 'code-string',
    tag: [tags.string, tags.regexp, tags.escape],
    color: 'var(--success)'
  },
  {
    label: 'code-number',
    tag: [tags.number, tags.bool, tags.atom, tags.null],
    color: 'var(--accent-strong)'
  },
  {
    label: 'code-type',
    tag: [tags.typeName, tags.className, tags.propertyName],
    color: 'var(--text-soft)'
  },
  {
    label: 'invalid',
    tag: tags.invalid,
    color: 'var(--danger)'
  }
]);

export const editorHighlightStyle = HighlightStyle.define(
  editorHighlightRules.map(({ label: _label, ...rule }) => rule)
);
