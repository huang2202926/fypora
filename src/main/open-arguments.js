import { extname, resolve } from 'node:path';

const DOCUMENT_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);

export function extractDocumentArgument(argv, { cwd = process.cwd() } = {}) {
  if (!Array.isArray(argv)) return null;

  for (let index = argv.length - 1; index >= 1; index -= 1) {
    const argument = argv[index];
    if (
      typeof argument !== 'string' ||
      !argument ||
      argument.startsWith('--')
    ) {
      continue;
    }
    if (!DOCUMENT_EXTENSIONS.has(extname(argument).toLowerCase())) continue;
    return resolve(cwd, argument);
  }

  return null;
}
