// A Headroom MCP server stand-in: compresses to the first 100 characters (or barely, for BARELY) and keeps originals by hash.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const store = new Map();
const server = new McpServer({ name: 'headroom', version: '1' });
const reply = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
server.registerTool('headroom_compress', { inputSchema: { content: z.string() } }, ({ content }) => {
  if (content.includes('STUCK')) return new Promise(() => {});
  const hash = `h${store.size + 1}`;
  store.set(hash, content);
  if (content.includes('NOHASH')) return reply({ compressed: 'x' });
  if (content.includes('NOTEXT')) return reply({ hash });
  const compressed = content.includes('BARELY') ? content.slice(0, -1) : content.slice(0, 100);
  return reply({ compressed, hash, original_tokens: content.length / 4, compressed_tokens: compressed.length / 4 });
});
server.registerTool('headroom_retrieve', { inputSchema: { hash: z.string() } }, ({ hash }) =>
  reply(store.has(hash) ? { hash, original_content: store.get(hash) } : { error: 'unknown hash' }));
await server.connect(new StdioServerTransport());
