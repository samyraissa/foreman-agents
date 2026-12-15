import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// The same rule the Headroom hooks use: only outputs worth a retrieval round trip, and only real savings.
const MIN_CHARS = 12_000;
const MIN_SAVING = 0.1;
// A teammate is waiting for the output: past this, it goes out whole.
const SHRINK_MS = 10_000;

const firstText = (reply: Awaited<ReturnType<Client['callTool']>>) => (reply.content as { text?: string }[])[0]?.text ?? '';

/** One Headroom server per run: compresses the team tools' large outputs and keeps the originals for retrieval. */
export class Headroom {
  /** Whether the server started. It starts in the background: a slow or broken one must not hold the team up. */
  readonly ready: Promise<boolean>;
  private readonly client = new Client({ name: 'foreman-team', version: '1' });
  private readonly minChars: number;
  private readonly shrinkMs: number;
  private connected = false;

  private constructor([binary, ...args]: string[], minChars: number, shrinkMs: number) {
    this.minChars = minChars;
    this.shrinkMs = shrinkMs;
    this.ready = this.client.connect(new StdioClientTransport({ command: binary!, args, stderr: 'ignore' }))
      .then(() => { this.connected = true; }, () => {})
      .then(() => this.connected);
  }

  /** undefined when there is no command. */
  static start(command: string[] | undefined, minChars = MIN_CHARS, shrinkMs = SHRINK_MS) {
    return command && new Headroom(command, minChars, shrinkMs);
  }

  /** The text itself when small, when Headroom is not ready or fails, or when it saves under 10%; else the compressed text and its hash. */
  async shrink(text: string) {
    if (!this.connected || text.length < this.minChars) return text;
    try {
      const reply = await this.client.callTool({ name: 'headroom_compress', arguments: { content: text } }, undefined, { timeout: this.shrinkMs });
      const { compressed, hash } = JSON.parse(firstText(reply));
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
