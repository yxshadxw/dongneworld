// 정부 지도 조각(gov, base)을 태겸 PC 같은 국내 서버에서 먼저 받아 본다.
// 주소는 where.json 의 home 에 적는다. 비어 있거나, 서버가 꺼졌거나, 파일이 없으면 이 사이트의 자료를 쓴다.
const Where = (() => {
  const AGAIN = 5 * 60e3;
  let home, at = 0;
  const soon = (url, ms, o) => fetch(url, { signal: AbortSignal.timeout(ms), credentials: 'omit', ...o });
  async function find(base) {
    try {
      const { home: h } = await (await soon(base + 'where.json', 4000, { cache: 'no-cache' })).json();
      if (!/^https:\/\/[a-z0-9.-]+\/([\w.-]+\/)*$/.test(h)) return '';
      const r = await soon(h + 'alive', 2500, { cache: 'no-store' });
      return r.ok && (await r.text()).trim() === 'dongne' ? h : '';
    } catch { return ''; }
  }
  // 받은 바이트를 돌려준다. 못 받으면 null 이고, 그때는 부른 쪽이 원래 주소에서 받는다.
  async function get(base, path) {
    if (!/^(gov|base)\/[^/]+\.bin(\?|$)/.test(path)) return null;
    if (home === undefined || home === '' && Date.now() - at > AGAIN) { at = Date.now(); home = find(base); }
    const h = home = await home;
    if (!h) return null;
    try {
      const r = await soon(h + path, 20000);
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
      if (r.status === 404) return null;
    } catch {}
    home = ''; at = Date.now();
    return null;
  }
  return { get };
})();
if (typeof module !== 'undefined') module.exports = Where;
