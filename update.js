// 새 버전 알림: 올려 둔 version.js의 번호가 지금 것과 다르면 아래에 알약 모양 [새로고침]을 띄워요.
// 저절로 새로고침하지는 않아요(듣던 중에 끊기지 않게). 모양은 교구출석부의 알림을 따랐어요.
import { VERSION, latestIn } from './version.js';

export function watchUpdates(beforeReload) {
  const view = document.getElementById('view');
  let bar = null;

  // 아래 조작 버튼을 가리지 않게 그 위에 둬요.
  const place = () => { if (bar) bar.style.bottom = `${(view.querySelector('.bottom')?.offsetHeight ?? 0) + 12}px`; };
  const size = new ResizeObserver(place);
  const follow = () => {
    size.disconnect();
    const bottom = view.querySelector('.bottom');
    if (bottom) size.observe(bottom);
    place();
  };

  function show() {
    const part = (className, textContent) => Object.assign(document.createElement('span'), { className, textContent });
    bar = Object.assign(document.createElement('button'), { id: 'updateBar', type: 'button' });
    bar.append(part('', '새 버전이 있어요'), part('act', '새로고침'));
    bar.onclick = async () => {
      await beforeReload();
      location.reload();
    };
    document.body.append(bar);
    new MutationObserver(follow).observe(view, { childList: true });
    follow();
  }

  async function check() {
    if (bar || document.hidden) return;
    try {
      const res = await fetch('version.js', { cache: 'no-store' });
      const latest = res.ok ? latestIn(await res.text()) : null;
      if (latest && latest !== VERSION && !bar) show();
    } catch {} // 인터넷이 없으면 다음에 다시 봐요
  }

  // 폰은 앱을 다시 열어도 같은 화면이 이어질 때가 많아서, 돌아올 때마다와 1분마다 확인해요.
  check();
  setInterval(check, 60 * 1000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
}
