import { parseSermon, flatten, formatTime, repeatRange, refreshHeadings } from './text.js';
import { readSermonFile, fetchUpnote } from './files.js';
import { cleanMp3, buildTrack, indexAt } from './mp3.js';
import { synthesize, voiceFor, VOICES } from './tts.js';
import * as db from './db.js';
import { HISTORY, VERSION } from './version.js';
import { watchUpdates } from './update.js';

const view = document.getElementById('view');
const audio = document.getElementById('audio');
const SPEEDS = [0.9, 1, 1.2];
const ROUNDS = [1, 2, 3, 5, 10, 0]; // 0은 무한

const settings = {
  get key() { return localStorage.getItem('ttsKey') || ''; },
  set key(v) { localStorage.setItem('ttsKey', v); },
  get voice() { return localStorage.getItem('voice') || VOICES[0].id; },
  set voice(v) { localStorage.setItem('voice', v); },
  get speed() { return Number(localStorage.getItem('speed')) || 1; },
  set speed(v) { localStorage.setItem('speed', v); },
  get rounds() { return Number(localStorage.getItem('rounds') ?? 1); },
  set rounds(v) { localStorage.setItem('rounds', v); },
};

let player = null; // 지금 열린 설교

// 화면 조각 만들기. 설교 글은 항상 글자로만 넣어요.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== false));
  return node;
}
const button = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
const header = (title, ...right) =>
  el('header', {}, title ? button('‹ 목록', () => go(''), 'plain') : null, el('h1', { textContent: title || '설교 듣기' }), ...right);

function go(hash) {
  if (location.hash.slice(1) === hash) render();
  else location.hash = hash;
}

function closePlayer() {
  if (!player) return;
  savePosition();
  player.cancelled = true;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if (player.url) URL.revokeObjectURL(player.url);
  player = null;
}

let renderCount = 0;
async function render() {
  closePlayer();
  const turn = ++renderCount;
  const [page, id] = location.hash.slice(1).split('/');
  let screen;
  if (page === 'add') screen = addScreen();
  else if (page === 'settings') screen = settingsScreen();
  else if (page === 'play') screen = await playScreen(id, turn);
  else screen = await listScreen();
  if (turn !== renderCount || !screen) return;
  view.replaceChildren(...screen);
  window.scrollTo(0, 0);
  if (player) mark(player.index, true);
}

// ── 목록 ──
async function listScreen() {
  const sermons = (await db.allSermons()).sort((a, b) => b.createdAt - a.createdAt);
  const items = sermons.map((s) => {
    const total = flatten(s.paragraphs).length;
    const percent = Math.round((s.position / total) * 100);
    return el('li', {},
      el('a', { href: `#play/${s.id}` },
        el('strong', { textContent: s.title }),
        el('span', { textContent: `${s.playCount}번 들음${percent ? ` · ${percent}%부터 이어 듣기` : ''}` })));
  });
  return [
    header('', button('설정', () => go('settings'), 'plain')),
    settings.key ? null : el('p', { className: 'notice' }, '목소리를 쓰려면 먼저 ', el('a', { href: '#settings', textContent: '설정에서 음성 키' }), '를 넣어 주세요.'),
    items.length ? el('ul', { className: 'list' }, ...items) : el('p', { className: 'empty', textContent: '아직 설교문이 없어요.' }),
    el('div', { className: 'bottom' }, button('+ 설교문 올리기', () => go('add'), 'primary')),
  ].filter(Boolean);
}

// ── 올리기 ──
function addScreen() {
  const title = el('input', { placeholder: '제목' });
  const body = el('textarea', { placeholder: '여기에 설교문을 붙여넣으세요', rows: 14 });
  const message = el('p', { className: 'error' });
  const file = el('input', { type: 'file', accept: '.txt,.docx' });
  file.onchange = async () => {
    const picked = file.files[0];
    if (!picked) return;
    message.textContent = '';
    try {
      body.value = await readSermonFile(picked);
      if (!title.value) title.value = picked.name.replace(/\.(txt|docx)$/i, '');
    } catch (e) {
      message.textContent = e.message;
    }
  };
  const link = el('input', { type: 'url', placeholder: 'https://getupnote.com/share/...' });
  const grab = button('가져오기', async () => {
    message.textContent = '';
    grab.disabled = true;
    try {
      const { title: fetchedTitle, text } = await fetchUpnote(link.value);
      body.value = text;
      if (!title.value.trim() && fetchedTitle) title.value = fetchedTitle;
    } catch (e) {
      message.textContent = e.message;
    }
    grab.disabled = false;
  }, 'fit');
  const save = button('저장', async () => {
    const paragraphs = parseSermon(body.value);
    if (!paragraphs.length) { message.textContent = '설교문이 비어 있어요.'; return; }
    save.disabled = true;
    const sermon = {
      id: `s${Date.now()}`,
      title: title.value.trim() || paragraphs[0].sentences[0].slice(0, 30),
      createdAt: Date.now(),
      paragraphs,
      playCount: 0,
      position: 0,
    };
    try {
      await db.saveSermon(sermon);
      go(`play/${sermon.id}`);
    } catch {
      save.disabled = false;
      message.textContent = '저장하지 못했어요. 폰 저장 공간을 확인해 주세요.';
    }
  }, 'primary');
  return [
    header('올리기'),
    el('label', {}, '파일에서 가져오기 (txt, docx)', file),
    el('label', {}, 'UpNote 링크', el('div', { className: 'row' }, link, grab)),
    title, body, message,
    el('div', { className: 'bottom' }, save),
  ];
}

// ── 설정 ──
function settingsScreen() {
  const key = el('input', { type: 'password', value: settings.key, placeholder: '음성 키 붙여넣기', autocomplete: 'off' });
  const voice = el('select', {}, ...VOICES.map((v) => el('option', { value: v.id, textContent: v.name })));
  voice.value = settings.voice;
  const message = el('p', { className: 'status' });
  const apply = () => { settings.key = key.value.trim(); settings.voice = voice.value; };
  const test = button('목소리 들어 보기', async () => {
    apply();
    if (!settings.key) { message.textContent = '키를 먼저 넣어 주세요.'; return; }
    message.textContent = '만드는 중…';
    test.disabled = true;
    try {
      const bytes = await synthesize('태초에 하나님이 천지를 창조하시니라.', settings.voice, settings.key);
      audio.src = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      audio.playbackRate = 1;
      await audio.play().catch(() => {});
      message.textContent = '잘 연결됐어요.';
    } catch (e) {
      message.textContent = e.message;
    }
    test.disabled = false;
  });
  const steps = [
    '컴퓨터에서 console.cloud.google.com 에 구글 계정으로 들어가요.',
    '새 프로젝트를 만들고 결제 계정(카드)을 연결해요.',
    '"Cloud Text-to-Speech API"를 찾아 "사용"을 눌러요.',
    '"API 및 서비스 → 사용자 인증 정보"에서 API 키를 만들어요.',
    '키의 "API 제한"을 Text-to-Speech 하나로 정해 두면 안전해요.',
    '그 키를 위 칸에 붙여넣고 저장해요.',
  ];
  return [
    header('설정'),
    el('label', {}, '음성 키 (이 폰에만 저장돼요)', key),
    el('label', {}, '목소리', voice),
    test, message,
    el('details', {}, el('summary', { textContent: '음성 키 만드는 방법' }),
      el('ol', {}, ...steps.map((t) => el('li', { textContent: t }))),
      el('p', { textContent: '요금: 이 목소리는 매달 100만 자까지 무료이고, 넘으면 100만 자에 30달러예요(2026년 11월 확인). 설교 한 편은 보통 1만 자 안팎이에요.' })),
    el('details', {}, el('summary', { textContent: `버전 ${VERSION}` }),
      el('ul', {}, ...HISTORY.map((h) => el('li', { textContent: `${h.version} (${h.date}): ${h.note}` })))),
    el('div', { className: 'bottom' }, button('저장', () => { apply(); go(''); }, 'primary')),
  ];
}

// ── 듣기 ──
async function playScreen(id, turn) {
  const sermon = await db.getSermon(id);
  if (turn !== renderCount) return null;
  if (!sermon) { go(''); return null; }
  sermon.paragraphs = refreshHeadings(sermon.paragraphs);
  const sentences = flatten(sermon.paragraphs);
  const p = player = {
    sermon, sentences,
    index: Math.min(sermon.position, sentences.length - 1),
    voice: settings.voice,
    starts: null, url: null, duration: 0,
    repeat: null, // 반복 중인 범위 {kind, from, to}
    cancelled: false,
    done: 0, // 이번에 이어서 끝까지 들은 횟수
  };

  p.nodes = [];
  const text = el('main', { className: 'script' });
  sermon.paragraphs.forEach((para) => {
    const block = el(para.heading ? 'h2' : 'p');
    para.sentences.forEach((s) => {
      const i = p.nodes.length;
      const span = el('span', { textContent: s, onclick: () => seek(i) });
      p.nodes.push(span);
      block.append(span, ' ');
    });
    text.append(block);
  });

  p.status = el('p', { className: 'status' });
  p.make = button('목소리 만들기', () => prepare(p, true), 'primary');
  p.playButton = button('▶', toggle, 'play');
  p.repeatButtons = {
    para: button('문단 반복', () => toggleRepeat('para')),
    section: button('대지 반복', () => toggleRepeat('section')),
  };
  const speed = el('div', { className: 'row' }, ...SPEEDS.map((v) => {
    const b = button(`${v.toFixed(1)}배`, () => {
      settings.speed = v;
      audio.playbackRate = v;
      for (const other of speed.children) other.classList.toggle('on', other === b);
      showInfo();
    }, v === settings.speed ? 'on' : '');
    return b;
  }));
  const rounds = el('select', { ariaLabel: '전체 반복' }, ...ROUNDS.map((n) =>
    el('option', { value: n, textContent: n ? `전체 ${n}번` : '전체 무한 반복' })));
  rounds.value = settings.rounds;
  rounds.onchange = () => {
    settings.rounds = rounds.value;
    p.done = 0;
    showInfo();
  };
  p.controls = el('div', { className: 'controls', hidden: true },
    el('div', { className: 'row' },
      button('⏮ 대지', () => jumpHeading(-1)),
      button('◀ 문장', () => seek(p.index - 1)),
      p.playButton,
      button('문장 ▶', () => seek(p.index + 1)),
      button('대지 ⏭', () => jumpHeading(1))),
    el('div', { className: 'row' }, p.repeatButtons.para, p.repeatButtons.section, rounds),
    speed);

  const remove = button('삭제', async () => {
    if (!confirm(`"${sermon.title}"을(를) 지울까요? 되돌릴 수 없어요.`)) return;
    closePlayer();
    await db.deleteSermon(sermon.id);
    go('');
  }, 'plain');

  p.count = el('p', { className: 'count', textContent: `${sermon.playCount}번 들음` });
  p.info = el('p', { className: 'count' });
  prepare(p, false);
  return [header(sermon.title, remove), p.count, p.info, text, el('div', { className: 'bottom' }, p.status, p.make, p.controls)];
}

// 저장된 음성이 다 있으면 바로 이어 붙이고, 없으면 '만들기'를 눌렀을 때만 받아요.
async function prepare(p, create) {
  p.make.disabled = true;
  const { sermon, sentences, voice } = p;
  const chars = sentences.reduce((n, s) => n + s.text.length, 0);
  try {
    const clips = [];
    for (let i = 0; i < sentences.length; i++) {
      const actualVoice = voiceFor(sentences[i].text, voice).name;
      let clip = await db.getClip(sermon.id, actualVoice, i);
      if (p.cancelled) return;
      if (!clip) {
        if (!create) {
          p.status.textContent = `음성이 아직 없어요. 약 ${chars.toLocaleString()}자예요.`;
          p.make.disabled = false;
          return;
        }
        if (!settings.key) { go('settings'); return; }
        p.status.textContent = `목소리 만드는 중… ${i + 1} / ${sentences.length} (화면을 켜 두세요)`;
        clip = cleanMp3(await synthesize(sentences[i].text, voice, settings.key));
        await db.saveClip(sermon.id, actualVoice, i, clip);
        if (p.cancelled) return;
      }
      clips.push({ ...clip, para: sentences[i].para });
    }
    const track = buildTrack(clips);
    p.starts = track.starts;
    p.duration = track.duration;
    p.url = URL.createObjectURL(new Blob(track.parts, { type: 'audio/mpeg' }));
    audio.src = p.url;
    audio.onloadedmetadata = () => {
      audio.currentTime = p.starts[p.index];
      audio.playbackRate = settings.speed;
    };
    p.status.textContent = '';
    p.make.hidden = true;
    p.controls.hidden = false;
    showInfo();
    setMediaSession(p);
  } catch (e) {
    p.status.textContent = `${e.message} 다시 누르면 이어서 만들어요.`;
    p.make.disabled = false;
  }
}

// 지금 속도로 몇 분짜리인지
function showInfo() {
  const p = player;
  if (!p?.starts) return;
  const one = p.duration / settings.speed;
  const n = settings.rounds;
  let line = `설교 길이 ${formatTime(one)} (${settings.speed.toFixed(1)}배)`;
  if (n > 1) line += ` · ${n}번이면 ${formatTime(one * n)} · 지금 ${Math.min(p.done + 1, n)}번째`;
  if (n === 0) line += ` · 무한 반복 · 지금 ${p.done + 1}번째`;
  p.info.textContent = line;
}

function mark(i, jump = false) {
  const p = player;
  p.nodes[p.index]?.classList.remove('now');
  p.index = i;
  const node = p.nodes[i];
  node.classList.add('now');
  node.scrollIntoView({ block: 'center', behavior: jump ? 'auto' : 'smooth' });
}

function seek(i) {
  const p = player;
  if (!p) return;
  const target = Math.max(0, Math.min(i, p.sentences.length - 1));
  if (p.repeat) p.repeat = repeatRange(p.sentences, target, p.repeat.kind);
  mark(target);
  if (p.starts) audio.currentTime = p.starts[target];
  savePosition();
}

function toggle() {
  if (!player?.starts) return;
  if (audio.paused) audio.play().catch(() => { player.status.textContent = '재생하지 못했어요. 다시 눌러 주세요.'; });
  else audio.pause();
}

// 문단 반복과 대지 반복은 둘 중 하나만 켜져요.
function toggleRepeat(kind) {
  const p = player;
  p.repeat = p.repeat?.kind === kind ? null : repeatRange(p.sentences, p.index, kind);
  for (const [name, b] of Object.entries(p.repeatButtons)) {
    const on = p.repeat?.kind === name;
    b.classList.toggle('on', on);
    b.textContent = `${name === 'para' ? '문단' : '대지'} 반복${on ? ' 중' : ''}`;
  }
}

function jumpHeading(direction) {
  const p = player;
  const heads = p.sentences
    .map((s, i) => (s.heading && p.sentences[i - 1]?.para !== s.para ? i : -1))
    .filter((i) => i >= 0);
  const marks = [...new Set([0, ...heads])];
  const target = direction > 0 ? marks.find((i) => i > p.index) : marks.findLast((i) => i < p.index);
  if (target !== undefined) seek(target);
}

function follow() {
  const p = player;
  if (!p?.starts || audio.seeking) return;
  if (p.repeat) {
    const { from, to } = p.repeat;
    const end = to < p.sentences.length ? p.starts[to] : p.duration;
    if (audio.currentTime >= end - 0.3) { audio.currentTime = p.starts[from]; mark(from); return; }
  }
  const i = indexAt(p.starts, audio.currentTime);
  if (i !== p.index) { mark(i); savePosition(); }
}

function savePosition() {
  const p = player;
  if (!p) return;
  p.sermon.position = p.index;
  return db.saveSermon(p.sermon).catch(() => {});
}

function onEnded() {
  const p = player;
  if (!p?.starts) return;
  if (p.repeat) {
    seek(p.repeat.from);
    audio.play().catch(() => {});
    return;
  }
  p.sermon.playCount += 1;
  p.count.textContent = `${p.sermon.playCount}번 들음`;
  mark(0);
  audio.currentTime = 0;
  savePosition();
  p.done += 1;
  if (!settings.rounds || p.done < settings.rounds) audio.play().catch(() => {});
  else p.done = 0;
  showInfo();
}

// 잠금 화면의 재생 버튼
function setMediaSession(p) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: p.sermon.title, artist: '설교 듣기' });
  const actions = {
    play: toggle,
    pause: toggle,
    previoustrack: () => seek(player.index - 1),
    nexttrack: () => seek(player.index + 1),
  };
  for (const [name, handler] of Object.entries(actions)) navigator.mediaSession.setActionHandler(name, handler);
}

audio.addEventListener('timeupdate', follow);
audio.addEventListener('ended', onEnded);
audio.addEventListener('play', () => { if (player?.playButton) player.playButton.textContent = '⏸'; });
audio.addEventListener('pause', () => {
  if (!player?.playButton) return;
  player.playButton.textContent = '▶';
  savePosition();
});
window.addEventListener('hashchange', render);
window.addEventListener('pagehide', savePosition);
navigator.storage?.persist?.(); // 폰이 저장한 것을 함부로 지우지 않게 요청
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
render();
watchUpdates(savePosition);
