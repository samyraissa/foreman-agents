#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.ts';
import { doctor, hookCommand, install, uninstall } from './install.ts';
import { serve, WEB_DIR, writePortFile } from './server.ts';
import { simulate } from './simulate.ts';

const [cmd, ...rest] = process.argv.slice(2);
const repoFile = (p: string) => fileURLToPath(new URL('../' + p, import.meta.url));

try {
  const cfg = loadConfig(rest);
  switch (cmd) {
    case 'serve': {
      const { port } = await serve(cfg);
      process.on('exit', writePortFile(cfg.portFile!, port));
      // a signal skips 'exit' unless handled
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => process.exit());
      console.log(`foreman-agents: http://127.0.0.1:${port}/`);
      if (!existsSync(join(WEB_DIR, 'index.html'))) console.log('warning: web/dist missing, run npm run build first for the UI');
      break;
    }
    case 'simulate':
      await simulate(cfg, rest);
      break;
    case 'team': {
      const { PACKAGES_MISSING, packagesInstalled } = await import('./team/tools.ts');
      if (!packagesInstalled()) throw new Error(PACKAGES_MISSING);
      const { teamCommand } = await import('./team/cli.ts');
      await teamCommand(cfg, rest);
      break;
    }
    case 'install': {
      const hook = repoFile('hook/fa-hook.sh');
      // npx runs from a cache npm may empty, and settings.json would keep pointing into it
      if (/[\\/]_npx[\\/]/.test(hook)) throw new Error('install needs a permanent copy, not npx: install the package with npm install -g (see the README), then run foreman-agents install');
      console.log(install(cfg.settingsPath, hookCommand(hook, cfg.spoolDir), hookCommand(repoFile('hook/fa-ask.sh'), cfg.portFile!)));
      console.log('restart any open Claude Code sessions: they do not pick up hooks added while they run');
      break;
    }
    case 'uninstall':
      console.log(uninstall(cfg.settingsPath));
      break;
    case 'doctor':
      console.log(doctor(cfg));
      console.log(`\nteam mode:\n${(await import('./team/tools.ts')).teamReport().join('\n')}`);
      break;
    default:
      console.error('usage: foreman-agents (in a clone: node src/cli.ts) serve [--port N] | team run --goal "…" | team mcp --lead claude | team history [--project PATH] | simulate [x.jsonl] [--copies N] [--speed X] [--scenario pixel|hybrid|done|fire|ask|team] | install | uninstall | doctor');
      process.exitCode = 1;
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
