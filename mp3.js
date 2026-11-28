// 문장별 MP3를 하나로 이어 붙여요. 프레임 수로 길이를 정확히 셉니다.

const BITRATES = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function frameAt(b, i) {
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 3;
  const layer = (b[i + 1] >> 1) & 3;
  if (layer !== 1 || version === 1) return null; // Layer III만
  const mpeg1 = version === 3;
  const bitrate = BITRATES[mpeg1 ? 1 : 2][b[i + 2] >> 4];
  const rate = RATES[version][(b[i + 2] >> 2) & 3];
  if (!bitrate || !rate) return null;
  const samples = mpeg1 ? 1152 : 576;
  const length = Math.floor((samples / 8) * bitrate * 1000 / rate) + ((b[i + 2] >> 1) & 1);
  return { length, seconds: samples / rate };
}

// 꼬리표(ID3, Xing/Info)를 버리고 소리 프레임만 남겨요.
export function cleanMp3(bytes) {
  let i = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    i = 10 + ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]);
  }
  const frames = [];
  let seconds = 0;
  let size = 0;
  while (i + 4 <= bytes.length) {
    const f = frameAt(bytes, i);
    if (!f || i + f.length > bytes.length) { i++; continue; }
    const frame = bytes.subarray(i, i + f.length);
    i += f.length;
    if (!frames.length && isInfoFrame(frame)) continue;
    frames.push(frame);
    seconds += f.seconds;
    size += frame.length;
  }
  if (!frames.length) throw new Error('받은 음성을 읽지 못했어요.');
  const data = new Uint8Array(size);
  let at = 0;
  for (const f of frames) { data.set(f, at); at += f.length; }
  return { data, seconds };
}

function isInfoFrame(frame) {
  const head = String.fromCharCode(...frame.subarray(0, 48));
  return head.includes('Xing') || head.includes('Info');
}

// 같은 형식의 빈 프레임으로 쉬는 시간을 만들어요.
export function silence(like, wanted) {
  const header = Uint8Array.from(like.subarray(0, 4));
  header[1] |= 0x01; // CRC 없음
  header[2] &= ~0x02; // 패딩 없음
  const { length, seconds } = frameAt(header, 0);
  const count = Math.round(wanted / seconds);
  const data = new Uint8Array(length * count);
  for (let i = 0; i < count; i++) data.set(header, i * length);
  return { data, seconds: seconds * count };
}

// clips: [{data, seconds, para}] → 하나의 음성과 문장별 시작 시각
export function buildTrack(clips) {
  const parts = [];
  const starts = [];
  let time = 0;
  clips.forEach((clip, i) => {
    starts.push(time);
    parts.push(clip.data);
    time += clip.seconds;
    const next = clips[i + 1];
    const pause = silence(clip.data, !next || next.para !== clip.para ? 0.9 : 0.35);
    parts.push(pause.data);
    time += pause.seconds;
  });
  return { parts, starts, duration: time };
}

// 지금 시각에 읽고 있는 문장 번호
export function indexAt(starts, time) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= time + 0.03) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
