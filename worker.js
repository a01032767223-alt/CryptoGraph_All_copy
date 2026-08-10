/**
 * 코인 시황 관제탑 — 업비트 중계용 Cloudflare Worker
 *
 * 업비트는 브라우저 직접 호출을 보장하지 않는다. 공식 문서에도
 * 요청 한도를 넘으면 CORS 오류가 나며 별도 프록시 구성을 권한다고 적혀 있다.
 * 이 워커가 그 프록시 역할을 한다.
 *
 * 배포 절차
 *   1. dash.cloudflare.com → Workers & Pages → Create → Worker
 *   2. 이 파일 내용을 그대로 붙여넣고 Deploy
 *   3. 발급된 주소를 index.html 의 MY_PROXY 에 넣는다
 *      const MY_PROXY = "https://coin-tower.내계정.workers.dev/?url=";
 *
 * 무료 요금제 하루 10만 요청이면 개인 사용에는 넉넉하다.
 */

const ALLOW_HOST = "api.upbit.com";

/* 필요하면 자기 도메인만 남겨 접근을 좁힐 수 있다.
   빈 배열이면 모든 출처를 허용한다. */
const ALLOW_ORIGINS = [];

function corsHeaders(origin) {
  const allow = ALLOW_ORIGINS.length === 0
    ? "*"
    : (ALLOW_ORIGINS.includes(origin) ? origin : ALLOW_ORIGINS[0]);
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET,OPTIONS",
    "Access-Control-Allow-Headers": "accept,content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

const fail = (msg, status, cors) =>
  new Response(JSON.stringify({ error: msg }), {
    status,
    headers: { ...cors, "content-type": "application/json; charset=utf-8" }
  });

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin);

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") return fail("GET 만 허용합니다", 405, cors);

    const target = new URL(request.url).searchParams.get("url");

    /* url 파라미터 없이 그냥 접속하면 상태 페이지를 보여준다.
       배포가 제대로 됐는지 눈으로 확인하는 용도. */
    if (!target) {
      return new Response(JSON.stringify({
        service: "코인 시황 관제탑 — 업비트 중계기",
        status: "작동 중",
        deployed: true,
        usage: "?url=https%3A%2F%2Fapi.upbit.com%2Fv1%2Fmarket%2Fall",
        hint: "이 화면이 보이면 배포 성공입니다. index.html 의 MY_PROXY 에 이 주소 + '/?url=' 를 넣으세요."
      }, null, 2), {
        headers: { ...cors, "content-type": "application/json; charset=utf-8" }
      });
    }

    let dest;
    try { dest = new URL(target); }
    catch { return fail("주소 형식이 올바르지 않습니다", 400, cors); }

    /* 업비트 외의 주소로는 중계하지 않는다 (공개 오픈 프록시가 되지 않도록) */
    if (dest.hostname !== ALLOW_HOST)
      return fail(ALLOW_HOST + " 만 중계합니다", 403, cors);
    if (dest.protocol !== "https:")
      return fail("https 만 허용합니다", 400, cors);

    try {
      /* 5초 캐시로 업비트 요청 한도를 함께 보호한다 */
      const upstream = await fetch(dest.toString(), {
        method: "GET",
        headers: { accept: "application/json" },
        cf: { cacheTtl: 5, cacheEverything: true }
      });

      const body = await upstream.text();
      return new Response(body, {
        status: upstream.status,
        headers: {
          ...cors,
          "content-type": "application/json; charset=utf-8",
          "cache-control": "public, max-age=5"
        }
      });
    } catch (e) {
      return fail("업비트 응답 실패: " + e.message, 502, cors);
    }
  }
};
