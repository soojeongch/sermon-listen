// txt, docx 파일에서 글자를 꺼내요. 파일은 폰 밖으로 나가지 않아요.

export async function readSermonFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx')) return docxToText(bytes);
  if (name.endsWith('.txt')) return decodeText(bytes);
  throw new Error('txt 또는 docx 파일만 올릴 수 있어요.');
}

export function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr').decode(bytes); // 옛 한글 파일
  }
}

// docx는 zip 파일이라, 안의 word/document.xml만 풀어요.
async function unzipEntry(bytes, wanted) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('docx 파일이 깨진 것 같아요.');
  let at = view.getUint32(end + 16, true);
  const count = view.getUint16(end + 10, true);

  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const skip = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    if (name === wanted) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return data;
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    at += 46 + nameLen + skip;
  }
  throw new Error('docx 파일에서 본문을 찾지 못했어요.');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|\w+);/gi, (all, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return Number.isFinite(code) ? String.fromCodePoint(code) : all;
  });
}

export function xmlToText(xml) {
  return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [])
    .map((p) => {
      let line = '';
      for (const m of p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)) {
        if (m[2]) line += m[2] === 'tab' ? ' ' : '\n';
        else line += m[1];
      }
      line = decodeEntities(line);
      // 워드의 제목 스타일은 대지로 봐요
      return /<w:pStyle w:val="(Heading|제목)?[1-3]"|<w:pStyle w:val="Heading/.test(p) && line.trim()
        ? `# ${line}`
        : line;
    })
    .join('\n');
}

async function docxToText(bytes) {
  return xmlToText(new TextDecoder().decode(await unzipEntry(bytes, 'word/document.xml')));
}

function extractShineEditor(html) {
  const open = /<div\b[^>]*\bid=["']shine-editor["'][^>]*>/i.exec(html);
  if (!open) return null;
  const start = open.index + open[0].length;
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = start;
  let depth = 1;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('</')) depth--;
    else if (!m[0].endsWith('/>')) depth++;
    if (depth === 0) return html.slice(start, m.index);
  }
  return html.slice(start);
}

const BLOCK_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'p', 'li', 'blockquote']);

export function upnoteHtmlToText(html) {
  const inner = extractShineEditor(html || '');
  if (inner === null) return { title: '', text: '' };
  const stripped = inner.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  const cleanInline = (s) => decodeEntities(s).replace(/[\r\n\t ]+/g, ' ');
  const firstH2 = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(stripped);
  const title = firstH2 ? cleanInline(firstH2[1].replace(/<[^>]+>/g, '')).trim() : '';

  const lines = [];
  let current = '';
  let blockHasBr = false;
  const flush = () => {
    const line = cleanInline(current).trim();
    if (line) lines.push(line);
    else if (blockHasBr) lines.push('');
    current = '';
    blockHasBr = false;
  };

  for (const token of stripped.match(/<[^>]+>|[^<]+/g) || []) {
    if (token[0] === '<') {
      const m = /^<(\/?)([a-z0-9]+)/i.exec(token);
      if (!m) continue;
      const tag = m[2].toLowerCase();
      if (tag === 'hr') {
        flush();
        lines.push('');
      } else if (tag === 'br') {
        const line = cleanInline(current).trim();
        if (line) {
          lines.push(line);
          current = '';
          blockHasBr = false;
        } else {
          blockHasBr = true;
        }
      } else if (BLOCK_TAGS.has(tag)) {
        flush();
      }
    } else {
      current += token;
    }
  }
  flush();

  return { title, text: lines.join('\n') };
}

export async function fetchUpnote(url) {
  let parsed;
  try {
    parsed = new URL((url || '').trim());
  } catch {
    throw new Error('올바른 UpNote 공유 링크가 아니에요.');
  }
  if (!/^https?:$/.test(parsed.protocol) || !/^(www\.)?getupnote\.com$/i.test(parsed.hostname) || !parsed.pathname.startsWith('/share/')) {
    throw new Error('올바른 UpNote 공유 링크가 아니에요.');
  }
  let res;
  try {
    res = await fetch(parsed.href);
  } catch {
    throw new Error('글을 가져오지 못했어요. 링크가 공개 공유인지 확인해 주세요.');
  }
  if (!res.ok) throw new Error('글을 가져오지 못했어요. 링크가 공개 공유인지 확인해 주세요.');
  const result = upnoteHtmlToText(await res.text());
  if (!result.text.trim()) throw new Error('글을 가져오지 못했어요. 링크가 공개 공유인지 확인해 주세요.');
  return result;
}
