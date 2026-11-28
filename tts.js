// Google Cloud Text-to-Speech. 키는 폰 안에 저장된 것을 그때그때 받아 써요.

const URL = 'https://texttospeech.googleapis.com/v1/text:synthesize';

export const VOICES = [
  { id: 'ko-KR-Chirp3-HD-Charon', name: '남성 1 (차분함)' },
  { id: 'ko-KR-Chirp3-HD-Orus', name: '남성 2 (단단함)' },
  { id: 'ko-KR-Chirp3-HD-Kore', name: '여성 1 (또렷함)' },
  { id: 'ko-KR-Chirp3-HD-Aoede', name: '여성 2 (부드러움)' },
];

function explain(status, message) {
  if (status === 400 && /API key/i.test(message)) return '키가 맞지 않아요. 설정에서 다시 붙여넣어 주세요.';
  if (status === 403) return '키에 음성 서비스 사용 권한이 없어요. Text-to-Speech API 사용 설정과 결제 설정을 확인해 주세요.';
  if (status === 429) return '잠시 요청이 너무 많았어요. 조금 뒤에 다시 눌러 주세요.';
  return `음성을 만들지 못했어요. (${status}) ${message}`;
}

export async function synthesize(text, voice, key) {
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: 'ko-KR', name: voice },
          audioConfig: { audioEncoding: 'MP3' },
        }),
      });
    } catch {
      if (attempt >= 2) throw new Error('인터넷 연결을 확인해 주세요.');
      res = null;
    }
    if (res && res.ok) break;
    if (res && res.status !== 429 && res.status < 500) break;
    if (attempt >= 2) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(explain(res.status, body.error?.message || ''));
  return Uint8Array.from(atob(body.audioContent), (c) => c.charCodeAt(0));
}
