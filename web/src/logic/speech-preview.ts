const SENTENCES = new Intl.Segmenter(undefined, { granularity: 'sentence' });
const LIMIT = 112;

const TECHNICAL_LINES = [
  /^(?:\d{4}-\d\d-\d\d[T ]\d\d:\d\d|\[?\d\d:\d\d:\d\d\b|HTTP\/\d(?:\.\d)?\s+\d{3}\b)/iu,
  /^(?:\[(?:trace|debug|info|warn|error|fatal)\]|(?:trace|debug|info|warn(?:ing)?|error|fatal)[:\s]|(?:stdout|stderr|logs?)\s*:)/iu,
  /^(?:at \S+\s*\(.+\)|(?:\w*Error|Exception):)/u,
  /^(?:[$%]\s|PS [^>]+>|(?:npm|npx|pnpm|yarn|git|node|python|pip|cargo|curl|docker)\s+\S)/u,
  /^(?:(?:const|let|var|def|function|class|return|export|import)\s+\S.*[=({;]|[\w$.]+\(.*\)\s*;?$|[\w$.]+\s*=(?!=))/u,
  /^(?:[{}\]]|\[\s*(?:[\d"{'\[]|$)|"[^"]+"\s*:|<\/?[a-z][^>]*>)/u,
];
const TECHNICAL_SENTENCES = [
  /^(?:[\w-]+\s+)?(?:(?:[\w-]+_)?ids?|hash|sha\d*|commit|run|trace|requestid|c[oó]digo)\s*[:=#]/iu,
  /^(?:ids?|hash|sha\d*)\s+[^.!?]*[:=#]|^(?:ids?|hash|sha\d*|commit)\s+`?[a-f\d]{7,}\b/iu,
  /^c[oó]digo\s+(?:literal|da\s+decis[aã]o)|^(?:resumo completo|full summary|command|comando)\s*:/iu,
  /^(?:use|utilize|call|execute|run)\s+(?:`|\w+_\w+\b)/iu,
];
const IDENTIFIERS = [
  /\b(?:[\w-]+_)?(?:ids?|requestId|traceId|hash|sha\d*)\s*[:=#]\s*`?[\w.-]+`?/giu,
  /\b[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\b|\b(?=[a-f\d]*[a-f])(?=[a-f\d]*\d)[a-f\d]{7,}\b|\b[a-f]{12,}\b/giu,
  /\b(?:req(?:uest)?|run|task|session|trace|span|job|msg|team)[_-][a-z\d_-]+\b|\b[a-z][a-z\d]*-\d+\b|\b[a-z][a-z\d]*(?:_[a-z\d]+)+\b|#\d+\b/giu,
];
const FILLER = [
  /^(?:ok|feito|pronto|conclu[ií]do|done|resultado|resumo|resposta|an[aá]lise|summary|result|reply|analysis)[.!]?$/iu,
  /^(?:mem[oó]ria|decis[aã]o) (?:recuperada|encontrada)(?: com sucesso)?[.!]?$/iu,
  /^(?:memory|decision) (?:found|retrieved)(?: successfully)?[.!]?$/iu,
];

function readableSentences(line: string): string[] {
  const content = line.trim().replace(/^(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/u, '').replace(/[*_~]{2,}/g, '');
  if (TECHNICAL_LINES.some(pattern => pattern.test(content))) return [];
  const withoutMetadata = content.replace(/\([^()]*\b(?:ids?|hash|sha\d*|run|trace)\s*[:=#][^()]*\)/giu, '');
  const candidates: string[] = [];
  for (const { segment } of SENTENCES.segment(withoutMetadata)) {
    const sentence = segment.trim();
    if (TECHNICAL_SENTENCES.some(pattern => pattern.test(sentence))) continue;
    const prose = sentence.replace(/`+[^`]*`+/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/[^\s)]+/gi, '');
    const cleaned = IDENTIFIERS.reduce((text, pattern) => text.replace(pattern, ''), prose)
      .replace(/\s+/g, ' ')
      .replace(/\s+([,.!?])/g, '$1')
      .replace(/[\s,:;=-]+$/u, '')
      .trim();
    if (/\p{L}/u.test(cleaned)) candidates.push(cleaned);
  }
  return candidates;
}

/** Extract a short, readable part of the speech. The team transcript still owns the full text. */
export function speechPreview(text: string): string {
  const lines = text
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/(`{3,}|~{3,})[\s\S]*?(?:\1|$)/g, '')
    .replace(/<(pre|code)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, '')
    .split(/\r?\n/);
  const readable = lines.flatMap(readableSentences);
  const first = readable.find(sentence => !FILLER.some(pattern => pattern.test(sentence))) ?? readable[0] ?? '';
  const characters = Array.from(first);
  if (characters.length <= LIMIT) return first;
  const prefix = characters.slice(0, LIMIT - 1).join('');
  return (prefix.replace(/\s+\S*$/u, '') || prefix) + '…';
}
