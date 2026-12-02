// MAIN world. Single job: on request from content.js, perform ONE hard-coded
// read-only RPC (VxUbXb) and return a summary. No fetch/XHR interception,
// no request replay, the XSRF token is read on demand and never stored.
(() => {
  "use strict";
  if (window.top !== window) return;

  const TAG = "gch-v2";
  const MIN_INTERVAL_MS = 30000;
  const FORCE_INTERVAL_MS = 5000;
  // Whitelist: rpcid -> f.req argument string. Nothing else is ever sent.
  const RPC = { VxUbXb: "[]" };
  const ERR_NO_AT = "no XSRF token (SNlM0e)";

  const fetchRef = window.fetch.bind(window);
  let lastAt = 0;
  let busy = false;

  function post(msg) {
    window.postMessage(Object.assign({ __gch: TAG, to: "iso" }, msg), location.origin);
  }

  // batchexecute response: ")]}'" + (rt=c: length lines interleaved with JSON arrays).
  function extractRpc(text, rpcId) {
    const body = text.replace(/^\)\]\}'\s*/, "");
    const chunks = [];
    try { chunks.push(JSON.parse(body)); } catch (_) {
      for (const line of body.split("\n")) {
        const s = line.trim();
        if (!s.startsWith("[")) continue;
        try { chunks.push(JSON.parse(s)); } catch (_) {}
      }
    }
    for (const chunk of chunks) {
      if (!Array.isArray(chunk)) continue;
      for (const e of chunk) {
        if (Array.isArray(e) && e[0] === "wrb.fr" && e[1] === rpcId) {
          if (e[2] == null && Array.isArray(e[5]) && e[5].length > 0) {
            return { found: true, rpcErr: e[5][0], payload: null };
          }
          return { found: true, rpcErr: null, payload: typeof e[2] === "string" ? JSON.parse(e[2]) : null };
        }
      }
    }
    return { found: false, rpcErr: null, payload: null };
  }

  const tsMs = (a) =>
    Array.isArray(a) && typeof a[0] === "number" ? a[0] * 1000 + Math.floor((a[1] || 0) / 1e6) : null;

  function summarizeVx(inner) {
    if (!Array.isArray(inner)) return { ok: true, empty: true };
    // [0] = model/mode blocks: [id, ?, tmpl, [group], [sec,nanos]]
    const groupReset = {};
    if (Array.isArray(inner[0])) {
      for (const b of inner[0]) {
        if (!Array.isArray(b)) continue;
        const g = Array.isArray(b[3]) ? b[3][0] : null;
        const t = tsMs(b[4]);
        if (g != null && t && (!groupReset[g] || t > groupReset[g])) groupReset[g] = t;
      }
    }
    return {
      ok: true,
      empty: false,
      status: typeof inner[3] === "number" ? inner[3] : null,
      resetAt: tsMs(inner[4]),
      blocks: Array.isArray(inner[0]) ? inner[0].length : 0,
      features: Array.isArray(inner[2]) ? inner[2].length : 0,
      g1Reset: groupReset[1] || null,
      g2Reset: groupReset[2] || null
    };
  }

  async function callRpc(rpcId) {
    const wiz = window.WIZ_global_data || {};
    const at = wiz.SNlM0e;
    if (!at) return { ok: false, err: ERR_NO_AT };
    const qs = new URLSearchParams({
      rpcids: rpcId,
      "source-path": location.pathname,
      hl: document.documentElement.lang || navigator.language || "en",
      _reqid: String(100000 + Math.floor(Math.random() * 900000)),
      rt: "c"
    });
    if (wiz.cfb2h) qs.set("bl", wiz.cfb2h);
    if (wiz.FdrFJe) qs.set("f.sid", wiz.FdrFJe);
    const form = new URLSearchParams();
    form.set("f.req", JSON.stringify([[[rpcId, RPC[rpcId], null, "generic"]]]));
    form.set("at", at);
    const prefix = (location.pathname.match(/^\/u\/\d+/) || [""])[0];
    const res = await fetchRef(prefix + "/_/BardChatUi/data/batchexecute?" + qs.toString(), {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
        "x-same-domain": "1"
      },
      body: form.toString()
    });
    if (!res.ok) return { ok: false, err: "HTTP " + res.status };
    const parsed = extractRpc(await res.text(), rpcId);
    if (!parsed.found) return { ok: false, err: "no wrb.fr in response" };
    if (parsed.rpcErr != null) return { ok: false, err: "RPC error " + parsed.rpcErr };
    return summarizeVx(parsed.payload);
  }

  window.addEventListener("message", async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.__gch !== TAG || d.to !== "main" || d.type !== "vx") return;
    const minWait = d.force ? FORCE_INTERVAL_MS : MIN_INTERVAL_MS;
    if (busy || Date.now() - lastAt < minWait) return;
    busy = true;
    let res;
    try {
      res = await callRpc("VxUbXb");
    } catch (err) {
      res = { ok: false, err: String((err && err.message) || err) };
    } finally {
      busy = false;
    }
    if (!res || res.err !== ERR_NO_AT) lastAt = Date.now();
    post({ type: "vx", res });
  });
})();
