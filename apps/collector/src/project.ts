import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Names the project a folder belongs to: the outermost Git repository below the
 * home folder, so that nested repositories and worktrees count as one project.
 * Folders that no longer exist still resolve through the parents that do.
 */
export function createProjectResolver(home: string): (cwd: string) => string {
  const known = new Map<string, string>();
  return (cwd) => {
    let project = known.get(cwd);
    if (project === undefined) known.set(cwd, (project = resolve(cwd, home)));
    return project;
  };
}

function resolve(cwd: string, home: string): string {
  const relative = path.relative(home, cwd);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return '';
  let folder = home;
  for (const part of relative.split(path.sep)) {
    folder = path.join(folder, part);
    const git = path.join(folder, '.git');
    const stats = statSync(git, { throwIfNoEntry: false });
    // Tools may leave a `.git` folder without a repository in it.
    if (!stats || (stats.isDirectory() && !existsSync(path.join(git, 'HEAD')))) continue;
    // A worktree outside its repository: `.git` is a file that points back to it.
    const main = stats.isFile() && readFileSync(git, 'utf8').match(/^gitdir: (.+)\/\.git\/worktrees\//);
    return path.basename(main ? main[1] : folder);
  }
  return '';
}
