/** Comparable form of a path: `/` separators; Windows paths ignore case. */
export function comparable(path: string): string {
  const slashed = path.replace(/\\/g, '/').replace(/(?<=.)\/+$/, '');
  return /^[a-z]:/i.test(slashed) ? slashed.toLowerCase() : slashed;
}

export const samePath = (a: string, b: string): boolean => comparable(a) === comparable(b);

/** A repo-relative path with `/` separators, or undefined when it is absolute or leaves the root. */
export function safeRelative(file: string): string | undefined {
  const slashed = file.replace(/\\/g, '/');
  if (slashed.startsWith('/') || /^[a-z]:/i.test(slashed)) return undefined;
  const parts = slashed.split('/').filter((part) => part !== '' && part !== '.');
  // Windows drops trailing dots and spaces, so ".. " would also climb out.
  if (!parts.length || parts.some((part) => /^\.\.[. ]*$/.test(part))) return undefined;
  return parts.join('/');
}

/** `path` relative to `root`, or undefined when it is not inside it. */
export function relativeTo(root: string, path: string): string | undefined {
  const base = comparable(root);
  if (!comparable(path).startsWith(`${base}/`)) return undefined;
  return path.replace(/\\/g, '/').slice(base.length + 1);
}

export const baseName = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? '';

/** Name of the storage folder: all worktrees of a repo share their git common dir. */
export function repoName(commonDir: string | undefined, folder: string): string {
  if (!commonDir) return baseName(folder);
  return baseName(commonDir.replace(/\\/g, '/').replace(/\/+$/, '').replace(/\/[^/]*$/, ''));
}
