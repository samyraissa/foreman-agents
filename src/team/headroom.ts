import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// The same rule the Headroom hooks use: only outputs worth a retrieval round trip, and only real savings.
const MIN_CHARS = 12_000;
const MIN_SAVING = 0.1;

const firstText = (reply: Awaited<ReturnType<Client['callTool']>>) => (reply.content as { text?: string }[])[0]?.text ?? '';

/** One Headroom server per run: compresses the team tools' large outputs and keeps the originals for retrieval. */
export class Headroom {
  private readonly client: Client;
  private readonly minChars: number;

  private constructor(client: Client, minChars: number) {
    this.client = client;
    this.minChars = minChars;
  }

  /** undefined when there is no command or the server does not start: the team then runs uncompressed. */
  static async start(command: string[] | undefined, minChars = MIN_CHARS) {
    if (!command) return;
    const client = new Client({ name: 'foreman-team', version: '1' });
    try {
      await client.connect(new StdioClientTransport({ command: command[0]!, args: command.slice(1), stderr: 'ignore' }));
      return new Headroom(client, minChars);
    } catch {
      await client.close().catch(() => {});
      return;
    }
  }

  /** The text itself when small, when Headroom fails, or when it saves under 10%; else the compressed text and its hash. */
  async shrink(text: string) {
    if (text.length < this.minChars) return text;
    try {
      const { compressed, hash } = JSON.parse(firstText(await this.client.callTool({ name: 'headroom_compress', arguments: { content: text } })));
      if (typeof compressed !== 'string' || typeof hash !== 'string' || compressed.length > text.length * (1 - MIN_SAVING)) return text;
      return `${compressed}\n[Compressed by Headroom: call headroom_retrieve with hash=${hash} for the original.]`;
    } catch {
      return text;
    }
  }

  async retrieve(hash: string) {
    return firstText(await this.client.callTool({ name: 'headroom_retrieve', arguments: { hash } }));
  }

  close() {
    return this.client.close();
  }
}
