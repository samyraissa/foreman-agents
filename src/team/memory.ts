import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Harness, TeamUpdate } from '../../shared/team.ts';
import { projectPaths } from './paths.ts';

const require = createRequire(import.meta.url);
export const NOTE_KINDS = ['decision', 'finding', 'handoff'] as const;
export const MEMORY_KINDS = ['run', 'plan', 'war_room', 'task', 'broadcast', ...NOTE_KINDS] as const;
export const DEFAULT_BUDGET = 1800;
export const MIN_BUDGET = 1600;
export const MAX_BUDGET = 6000;

type Note = { kind: typeof NOTE_KINDS[number]; title: string; summary: string; files: string[] };
type Entry = Omit<Note, 'kind'> & {
  id: string; run: string; kind: typeof MEMORY_KINDS[number]; author: Harness | null;
};
export interface MemorySearch {
  query?: string;
  file?: string;
  related_to?: string;
  kind?: Entry['kind'];
  limit?: number;
  offset?: number;
  budget_bytes?: number;
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const pathKey = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path;

// Each artifact belongs to one run. Paths are shared vertices across runs.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS entry (
    id TEXT NOT NULL UNIQUE, run TEXT NOT NULL, kind TEXT NOT NULL,
    author TEXT, at INTEGER NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS file_edge (
    id TEXT NOT NULL REFERENCES entry(id), path TEXT NOT NULL, label TEXT NOT NULL, PRIMARY KEY (id, path)
  );
  CREATE INDEX IF NOT EXISTS file_neighbors ON file_edge (path, id);
  CREATE TABLE IF NOT EXISTS memory_edge (
    first TEXT NOT NULL REFERENCES entry(id), second TEXT NOT NULL REFERENCES entry(id), PRIMARY KEY (first, second)
  );
  CREATE INDEX IF NOT EXISTS memory_neighbors ON memory_edge (second, first);
  CREATE INDEX IF NOT EXISTS run_neighbors ON entry (run);
  CREATE INDEX IF NOT EXISTS recent_entries ON entry (at DESC, id);
  CREATE INDEX IF NOT EXISTS recent_kind ON entry (kind, at DESC, id);
  CREATE VIRTUAL TABLE IF NOT EXISTS entry_search USING fts5(
    title, summary, content='entry', tokenize='unicode61 remove_diacritics 2'
  );
  CREATE TRIGGER IF NOT EXISTS entry_insert AFTER INSERT ON entry BEGIN
    INSERT INTO entry_search(rowid, title, summary) VALUES (new.rowid, new.title, new.summary);
  END;
  CREATE TRIGGER IF NOT EXISTS entry_update AFTER UPDATE ON entry BEGIN
    INSERT INTO entry_search(entry_search, rowid, title, summary) VALUES ('delete', old.rowid, old.title, old.summary);
    INSERT INTO entry_search(rowid, title, summary) VALUES (new.rowid, new.title, new.summary);
  END;
`;

function preview(value: string, length: number) {
  const compact = value.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  if (compact.length <= length) return compact;
  const characters = Array.from(compact);
  return characters.length > length ? characters.slice(0, length - 1).join('') + '…' : compact;
}

function boundedPage(rows: Array<Pick<Entry, 'id' | 'kind' | 'title' | 'summary' | 'author'> & { at: number }>,
  offset: number, limit: number, budget: number) {
  const items: typeof rows = [];
  let next_offset: number | null = null;
  for (const row of rows.slice(0, limit)) {
    const item = { ...row, title: preview(row.title, 90), summary: preview(row.summary, 200) };
    const next = offset + items.length + 1;
    if (Buffer.byteLength(JSON.stringify({ items: [...items, item], next_offset: next })) > budget) break;
    items.push(item);
  }
  if (items.length < rows.length) next_offset = offset + items.length;
  return { items, next_offset };
}

export class RoomMemory {
  private readonly db: DatabaseSync;

  constructor(spoolDir: string, cwd: string) {
    const roomPath = realpathSync.native(cwd);
    const folder = join(spoolDir, '.rooms');
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
    this.db = new DatabaseSync(join(folder, hash(roomPath) + '.sqlite'));
    try {
      this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
      if (this.db.prepare('PRAGMA user_version').get()?.user_version === 0) {
        this.write(() => this.db.exec(SCHEMA + 'PRAGMA user_version = 1;'));
      }
    } catch (error) {
      this.close();
      throw error;
    }
  }

  close() { this.db.close(); }

  save(run: string, author: Harness, note: Note, related: string[]) {
    const files = projectPaths(note.files);
    const paths = [...new Set(files.map(pathKey))].sort();
    const id = hash(JSON.stringify([note.kind, note.title, note.summary, paths])).slice(0, 32);
    this.insert({ ...note, id, run, author, files }, related);
    return { id };
  }

  record(run: string, update: TeamUpdate) {
    if (update.kind === 'start') {
      this.insert({ id: run, run, kind: 'run', title: update.goal, summary: 'started', files: [], author: null });
    }
    if (update.kind === 'plan') {
      const { approach, success, risks, revision, revision_reason, author } = update.plan;
      const id = revision && revision > 1 ? `${run}:plan:${revision}` : `${run}:plan`;
      const parts = [success, risks ? `Risks: ${risks}` : '', revision_reason ? `Revision: ${revision_reason}` : ''].filter(Boolean);
      this.insert({ id, run, kind: 'plan', title: approach, summary: parts.join('\n'), files: [], author });
    }
    if (update.kind === 'war_room' && update.war_room.status === 'resolved') {
      const { id, topic, reason, decision, files, resolved_by, opened_by } = update.war_room;
      const summary = `Reason: ${reason}\nDecision: ${decision ?? ''}`.trim();
      this.insert({ id, run, kind: 'war_room', title: topic, summary, files, author: resolved_by ?? opened_by });
    }
    if (update.kind === 'task' && update.task.status === 'done') {
      const { id, title, result, verification, files, owner } = update.task;
      const summary = verification ? `${result}\nVerification: ${verification}` : result;
      this.insert({ id, run, kind: 'task', title, summary, files, author: owner });
    }
    if (update.kind === 'message' && update.message.to === 'all') {
      const { id, text, from } = update.message;
      this.insert({ id: `${run}:${id}`, run, kind: 'broadcast', title: 'Team message', summary: text, files: [], author: from });
    }
  }

  finish(run: string, outcome: 'completed' | 'incomplete' | 'cancelled' | 'interrupted') {
    this.db.prepare('UPDATE entry SET summary = ? WHERE id = ?').run(outcome, run);
  }

  get(id: string) {
    const row = this.db.prepare('SELECT id, run, kind, author, at, title, summary FROM entry WHERE id = ?').get(id);
    if (!row) throw new Error('Unknown room memory ID');
    const files = this.db.prepare('SELECT label FROM file_edge WHERE id = ? ORDER BY path').all(id).map(row => row.label);
    return { ...row, files };
  }

  search({ query, file, related_to, kind, limit = 8, offset = 0, budget_bytes = DEFAULT_BUDGET }: MemorySearch = {}) {
    const words = query?.match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0, 12);
    if (query && !words?.length) return { items: [], next_offset: null };
    const args: SQLInputValue[] = [];
    const where: string[] = [];
    if (words) {
      where.push('entry_search MATCH ?');
      args.push(words.map(word => `"${word}"`).join(' OR '));
    }
    if (file) {
      where.push('e.id IN (SELECT id FROM file_edge WHERE path = ?)');
      args.push(pathKey(projectPaths([file])[0]));
    }
    if (related_to) {
      where.push(`e.id != ? AND e.id IN (
        SELECT id FROM entry WHERE run = (SELECT run FROM entry WHERE id = ?)
        UNION SELECT neighbor.id FROM file_edge AS source JOIN file_edge AS neighbor USING (path) WHERE source.id = ?
        UNION SELECT second FROM memory_edge WHERE first = ?
        UNION SELECT first FROM memory_edge WHERE second = ?
      )`);
      args.push(related_to, related_to, related_to, related_to, related_to);
    }
    if (kind) { where.push('e.kind = ?'); args.push(kind); }
    const lexical = words ? {
      join: 'JOIN entry_search ON entry_search.rowid = e.rowid',
      rank: 'entry_search.rank, ',
      summary: "snippet(entry_search, 1, '', '', '…', 24)",
    } : { join: '', rank: '', summary: 'e.summary' };
    const filter = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const rows = this.db.prepare(`SELECT e.id, e.kind, e.author, e.at, e.title, ${lexical.summary} AS summary
      FROM entry AS e ${lexical.join} ${filter} ORDER BY ${lexical.rank}e.at DESC, e.id LIMIT ? OFFSET ?`)
      .all(...args, limit + 1, offset) as Parameters<typeof boundedPage>[0];
    return boundedPage(rows, offset, limit, budget_bytes);
  }

  private write<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      this.db.exec('COMMIT');
      return value;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private insert(entry: Entry, related: string[] = []) {
    this.write(() => {
      const result = this.db.prepare(`INSERT INTO entry (id, run, kind, author, at, title, summary)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
        .run(entry.id, entry.run, entry.kind, entry.author, Date.now(), entry.title, entry.summary);
      if (result.changes && entry.files.length) {
        const insert = this.db.prepare('INSERT OR IGNORE INTO file_edge (id, path, label) VALUES (?, ?, ?)');
        for (const file of entry.files) insert.run(entry.id, pathKey(file), file);
      }
      if (related.length) this.link(entry.id, related);
    });
  }

  private link(id: string, related: string[]) {
    const exists = this.db.prepare('SELECT 1 FROM entry WHERE id = ?');
    const link = this.db.prepare('INSERT OR IGNORE INTO memory_edge (first, second) VALUES (?, ?)');
    for (const target of new Set(related)) {
      if (id === target || !exists.get(target)) throw new Error('Use an existing, different room memory ID');
      link.run(...[id, target].sort());
    }
  }
}
