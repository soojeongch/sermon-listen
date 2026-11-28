// 설교문을 문단·문장·대지로 나눠요.

const MAX_LEN = 250; // 음성 서비스에 한 번에 보내는 최대 글자 수

const HEADING = /^(#{1,3}\s|[0-9]{1,2}[.)]\s|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4}\.\s|[①②③④⑤⑥⑦⑧⑨⑩]|[■●▶◆]|(첫째|둘째|셋째|넷째|다섯째|서론|본론|결론|대지|첫 번째|두 번째|세 번째|네 번째)(?=$|[\s,.:]))/;

export function isHeading(line) {
  return line.length <= 40 && HEADING.test(line);
}

function splitLong(sentence) {
  const out = [];
  let rest = sentence;
  while (rest.length > MAX_LEN) {
    const head = rest.slice(0, MAX_LEN);
    let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('，'));
    if (cut < MAX_LEN / 3) cut = head.lastIndexOf(' ');
    if (cut < 1) cut = MAX_LEN - 1;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export function splitSentences(line) {
  // 마침표 뒤에 빈칸이 있을 때만 끊어요. "1. "처럼 번호는 끊지 않아요.
  const marked = line.replace(/([.!?…。]+["'”’」』)\]]*)\s+/g, (m, end, offset) => {
    const before = line.slice(0, offset);
    if (end === '.' && /(^|\s)\d{1,3}$/.test(before)) return m;
    return end + '\n';
  });
  return marked.split('\n').map((s) => s.trim()).filter(Boolean).flatMap(splitLong);
}

export function formatTime(seconds) {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h) return `${h}시간 ${m}분`;
  return m ? `${m}분 ${total % 60}초` : `${total}초`;
}

// 입력: 글 전체. 출력: [{heading, sentences:[...]}]
export function parseSermon(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l)) // "----" 같은 줄은 버려요
    .map((line) => {
      const heading = isHeading(line);
      const clean = line.replace(/^(#{1,3}|[■●▶◆])\s*/, '').replace(/\*\*/g, '');
      return { heading, sentences: splitSentences(clean) };
    })
    .filter((p) => p.sentences.length);
}

// 화면과 음성이 같이 쓰는, 한 줄로 편 문장 목록
export function flatten(paragraphs) {
  return paragraphs.flatMap((p, para) =>
    p.sentences.map((text) => ({ text, para, heading: p.heading })),
  );
}
