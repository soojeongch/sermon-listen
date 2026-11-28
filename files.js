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

export function xmlToText(xml) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [])
    .map((p) => {
      let line = '';
      for (const m of p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)) {
        if (m[2]) line += m[2] === 'tab' ? ' ' : '\n';
        else line += m[1];
      }
      line = line.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (all, e) => {
        if (e[0] !== '#') return entities[e] ?? all;
        return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
      });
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
