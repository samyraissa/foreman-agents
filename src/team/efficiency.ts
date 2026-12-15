import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

// Every harness reads these words, so the savings reach teammates that have no token plugins of their own.
const LEAN = 'Work lean to save tokens: make the smallest complete change, keep messages, task results and request answers to a few lines, never restate context a teammate already has, and prefer code_find, code_skeleton and memory_search over reading whole files when those tools are available.';
const RTK = 'rtk is installed: run shell commands through it to shrink their output, for example rtk git status, rtk git diff, rtk test npm test, rtk grep PATTERN, rtk read FILE.';

/** The first-turn guidance on spending fewer tokens, with rtk only when it is installed. */
export function efficiencyGuide(rtk: boolean) {
  return rtk ? `${LEAN} ${RTK}` : LEAN;
}

export function rtkInstalled(path = process.env.PATH ?? '') {
  const name = process.platform === 'win32' ? 'rtk.exe' : 'rtk';
  return path.split(delimiter).filter(Boolean).some(dir => existsSync(join(dir.replace(/^"|"$/g, ''), name)));
}
