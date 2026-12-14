import type { Harness, TeamView } from '../../shared/team.ts';
import { isPending } from './state.ts';

export function projectPaths(files: string[]): string[] {
  return [...new Set(files.map(file => {
    const path = file.replaceAll('\\', '/').replace(/\/$/, '');
    if (/[:\u0000-\u001f]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Use a project-relative path without parent traversal');
    }
    return path;
  }))];
}

const pathKey = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path;

function overlaps(left: string, right: string) {
  const a = pathKey(left), b = pathKey(right);
  return a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
}

export function pathsOverlap(left: string[], right: string[]) {
  return left.some(a => right.some(b => overlaps(a, b)));
}

export function assertPathsAvailable(view: TeamView, files: string[], owner?: Harness) {
  const task = view.tasks.find(task => task.status === 'claimed' && task.owner !== owner && pathsOverlap(task.files, files));
  if (task) throw new Error(`Files overlap with a task claimed by ${task.owner}: ${task.title}`);
  const request = view.requests?.find(request => request.kind === 'delegate' && isPending(request) && request.to !== owner && pathsOverlap(request.files, files));
  if (request) throw new Error(`Files overlap with a delegation assigned to ${request.to}: ${request.id}`);
}
