// 앱 버전. 올릴 때마다 맨 위에 한 줄 더해요. 번호는 올린 때(월일.시)이고, 같은 시각에 또 올리면 -2를 붙여요.
export const HISTORY = [
  { version: 'v1129.11', date: '11월 29일', note: '버전 보기, 새 버전 알림, 새 버전 바로 받기' },
  { version: 'v1129.06', date: '11월 29일', note: '대지 반복' },
  { version: 'v1128.23', date: '11월 28일', note: '설교 길이 표시, 전체 반복' },
  { version: 'v1128.22', date: '11월 28일', note: '첫 버전' },
];
export const VERSION = HISTORY[0].version;

// 파일 글에서 맨 위 버전 번호를 꺼내요.
export const latestIn = (source) => source.match(/version: '([^']+)'/)?.[1] ?? null;
