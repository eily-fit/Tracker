/* is the whole app saved on the phone for use without internet? fill = download anything missing */
export const offline = { have: 0, total: 0, version: '' };
export function offlineCheck(fill, wait = 15000) {
  return new Promise(res => {
    const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!sw) return res(offline);
    const t = setTimeout(() => res(offline), wait);
    const on = e => { if (e.data && e.data.t === 'offline') { Object.assign(offline, e.data); clearTimeout(t); navigator.serviceWorker.removeEventListener('message', on); res(offline); } };
    navigator.serviceWorker.addEventListener('message', on);
    sw.postMessage({ t: fill ? 'repair' : 'status' });
  });
}
