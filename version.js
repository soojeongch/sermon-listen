// 앱 버전. 올릴 때마다 맨 위에 한 줄 더해요. 번호는 올린 때(월일.시)이고, 같은 시각에 또 올리면 -2를 붙여요.
export const HISTORY = [
  { version: 'v1207.09-3', date: '12월 7일', note: 'UpNote 링크로 올리기' },
  { version: 'v1207.09-2', date: '12월 7일', note: '본론1·본론2 같은 대지 제목도 알아봐요 (대지 반복 고침)' },
  { version: 'v1207.09', date: '12월 7일', note: '영어 문장은 영어 목소리로 읽어요' },
  { version: 'v1129.11', date: '11월 29일', note: '버전 보기, 새 버전 알림, 새 버전 바로 받기' },
  { version: 'v1129.06', date: '11월 29일', note: '대지 반복' },
  { version: 'v1128.23', date: '11월 28일', note: '설교 길이 표시, 전체 반복' },
  { version: 'v1128.22', date: '11월 28일', note: '첫 버전' },
];
export const VERSION = HISTORY[0].version;

// 파일 글에서 맨 위 버전 번호를 꺼내요.
export const latestIn = (source) => source.match(/version: '([^']+)'/)?.[1] ?? null;
