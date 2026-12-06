// 브리핑 기사모음 — 동기화 API (개인용, 토큰 보호)
// - GET /api/collection : X-Edit-Token 일치 시 전체 목록 반환
// - PUT /api/collection : X-Edit-Token 일치 시 전체 목록 저장
// - GET/PUT /api/info   : 정보 탭(수동 입력 글) — 같은 방식, 다른 키
// - GET/PUT/DELETE /api/rich/<id> : 기사모음 글의 '블로그용 원고'(표·그래프 이미지가 들어간 HTML) — 목록과 따로 저장(목록 4MB 한도 때문)
// KV: COLLECTION (키 "briefing-collection" · "briefing-info" · "rich:<id>")  ·  Secret: EDIT_TOKEN

const KEYS = { '/api/collection': 'briefing-collection', '/api/info': 'briefing-info' };
const MAX_BYTES = 4 * 1024 * 1024;

const ALLOWED_ORIGINS = [
  'https://junyoungcha83.github.io',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
];
function corsHeaders(req) {
  const origin = req.headers.get('Origin') || '';
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Token',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
function json(body, status, extra) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
}
const isValid = (p) => p && typeof p === 'object' && Array.isArray(p.items);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    // 블로그용 원고(글마다 하나) — {html} JSON, 글 하나에 3MB 까지
    const rm = url.pathname.match(/^\/api\/rich\/([A-Za-z0-9_-]{1,64})$/);
    if (rm) {
      const token = req.headers.get('X-Edit-Token') || '';
      if (!env.EDIT_TOKEN || token !== env.EDIT_TOKEN) return json({ error: 'unauthorized' }, 401, cors);
      const k = 'rich:' + rm[1];
      if (req.method === 'GET') {
        const raw = await env.COLLECTION.get(k);
        if (!raw) return json({ error: 'not_found' }, 404, cors);
        return new Response(raw, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      if (req.method === 'PUT') {
        const body = await req.text();
        if (body.length > 3 * 1024 * 1024) return json({ error: 'too_large' }, 413, cors);
        let parsed; try { parsed = JSON.parse(body); } catch { return json({ error: 'invalid_json' }, 400, cors); }
        if (!parsed || typeof parsed.html !== 'string') return json({ error: 'invalid_shape' }, 400, cors);
        await env.COLLECTION.put(k, body);
        return json({ ok: true, bytes: body.length }, 200, cors);
      }
      if (req.method === 'DELETE') { await env.COLLECTION.delete(k); return json({ ok: true }, 200, cors); }
      return json({ error: 'method_not_allowed' }, 405, cors);
    }

    const KEY = KEYS[url.pathname];
    if (KEY) {
      const token = req.headers.get('X-Edit-Token') || '';
      if (!env.EDIT_TOKEN || token !== env.EDIT_TOKEN) return json({ error: 'unauthorized' }, 401, cors);

      if (req.method === 'GET') {
        const raw = await env.COLLECTION.get(KEY);
        return new Response(raw || JSON.stringify({ items: [] }), {
          headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      if (req.method === 'PUT') {
        const body = await req.text();
        if (body.length > MAX_BYTES) return json({ error: 'too_large' }, 413, cors);
        let parsed;
        try { parsed = JSON.parse(body); } catch { return json({ error: 'invalid_json' }, 400, cors); }
        if (!isValid(parsed)) return json({ error: 'invalid_shape' }, 400, cors);
        await env.COLLECTION.put(KEY, body);
        return json({ ok: true, count: parsed.items.length }, 200, cors);
      }
      return json({ error: 'method_not_allowed' }, 405, cors);
    }

    if (url.pathname === '/' || url.pathname === '/api/health') return json({ ok: true, service: 'briefing-collection-api' }, 200, cors);
    return new Response('Not Found', { status: 404, headers: cors });
  },
};
