import { describe, expect, it } from 'vitest';
import { relativeTo, repoName, samePath } from '../src/core/paths';

describe('paths', () => {
  it('names the repo after the parent of the git common dir', () => {
    expect(repoName('D:/work/shop/.git', 'D:/elsewhere/worktree-3')).toBe('shop');
    expect(repoName('D:\\x\\repo\\.git\\', 'D:/x/wt')).toBe('repo');
    expect(repoName(undefined, 'D:\\work\\plain-folder\\')).toBe('plain-folder');
  });

  it('ignores drive-letter case and slash direction', () => {
    expect(samePath('d:\\Repo\\.git', 'D:/Repo/.git/')).toBe(true);
    expect(samePath('/home/A', '/home/a')).toBe(false);
    expect(relativeTo('d:\\Repo', 'D:/repo/src/A.ts')).toBe('src/A.ts');
    expect(relativeTo('D:/repo', 'D:/repo-2/a.ts')).toBeUndefined();
  });
});
