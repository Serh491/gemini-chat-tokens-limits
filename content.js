// Isolated world. Widget + per-chat accounting + reading /usage.
// Source of truth for limits is Google: percentages come from the /usage page
// (SSR relay-preload JSON), exhaustion status and reset time from the
// read-only RPC VxUbXb (via bridge.js). UI strings: _locales/{en,ru}.
(() => {
  "use strict";

  // ------------------------------------------------------------------ i18n
  const msg = (key, subs) => {
    try {
      const v = chrome.i18n.getMessage(key, subs == null ? undefined : subs.map(String));
      if (v) return v;
    } catch (_) {}
    return key;
  };
  const LANG = (() => {
    try { return chrome.i18n.getUILanguage() || "en"; } catch (_) { return navigator.language || "en"; }
  })();
  // 12-hour locales write "7:28 PM", 24-hour ones "09:05".
  const HOUR = new Intl.DateTimeFormat(LANG, { hour: "numeric" }).resolvedOptions().hour12 ? "numeric" : "2-digit";
  const DT_TIME = new Intl.DateTimeFormat(LANG, { hour: HOUR, minute: "2-digit" });
  const DT_DAY_TIME = new Intl.DateTimeFormat(LANG, { day: "numeric", month: "short", hour: HOUR, minute: "2-digit" });
  const PLURAL = new Intl.PluralRules(LANG);
  const fmtTurns = (n) => msg(PLURAL.select(n) === "one" ? "turnsOne" : "turnsOther", [n]);
  const NUM_PCT = new Intl.NumberFormat(LANG, { maximumFractionDigits: 1 });

  const TAG = "gch-v2";
  const IS_TOP = window.top === window;
  const store = chrome.storage.local;
  const ctxAlive = () => !!(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
  const sget = (keys) => new Promise((r) => {
    if (!ctxAlive()) { r({}); return; }
    try {
      store.get(keys, (res) => {
        if (chrome.runtime && chrome.runtime.lastError) { r({}); return; }
        r(res || {});
      });
    } catch (_) { r({}); }
  });
  const sset = (obj) => new Promise((r) => {
    if (!ctxAlive()) { r(); return; }
    try {
      store.set(obj, () => {
        void (chrome.runtime && chrome.runtime.lastError);
        r();
      });
    } catch (_) { r(); }
  });
  let writeQueue = Promise.resolve();
  function serialized(fn) {
    const p = writeQueue.then(fn, fn);
    writeQueue = p.catch(() => {});
    return p;
  }
  const chatKey = (id) => "chat:" + id;
  const OTHER = "__other";
  const normPath = () => location.pathname.replace(/^\/u\/\d+/, "");
  const accountPrefix = () => (location.pathname.match(/^\/u\/\d+/) || [""])[0];
  const onUsagePage = () => normPath() === "/usage";
  // Limits, attribution state and VxUbXb status belong to a Google account:
  // keep them per /u/N so several signed-in accounts do not overwrite each other.
  const acctId = () => { const m = location.pathname.match(/^\/u\/(\d+)/); return m ? m[1] : "0"; };
  const K = {
    usage: () => "usage@" + acctId(),
    attr: () => "attr@" + acctId(),
    vx: () => "vx@" + acctId()
  };

  // ---------------------------------------------------------------- utils
  // Heuristic, NOT the Gemini tokenizer. Uncalibrated: order-of-magnitude only.
  function estimateTokens(text) {
    if (!text) return 0;
    const cyr = (text.match(/[а-яё]/gi) || []).length;
    return Math.ceil(cyr / 3.2 + (text.length - cyr) / 4.0);
  }
  function fmtTok(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
    return String(Math.round(n));
  }
  const pad = (n) => String(n).padStart(2, "0");
  function fmtClock(ms) {
    const d = new Date(ms);
    return d.toDateString() === new Date().toDateString() ? DT_TIME.format(d) : DT_DAY_TIME.format(d);
  }
  function fmtLeft(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    if (d > 0) return msg("fmtLeftDays", [d, h]);
    return h > 0 ? msg("fmtLeftHours", [h, pad(mm)]) : msg("fmtLeftMinutes", [mm]);
  }
  function fmtAgo(ms) {
    const m = Math.round(ms / 60000);
    return m < 1 ? msg("agoJustNow") : m < 60 ? msg("agoMinutes", [m]) : msg("agoHours", [Math.round(m / 60)]);
  }
  const fmtPct = (v) => (v == null ? "—" : NUM_PCT.format(Math.round(v * 10) / 10) + "%");

  // ------------------------------------------------------ /usage scraping
  const MONTHS = {
    янв: 0, фев: 1, мар: 2, апр: 3, май: 4, мая: 4, июн: 5, июл: 6, авг: 7, сен: 8, окт: 9, ноя: 10, дек: 11,
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };

  // Fallback DOM parser (RU/EN /usage page): "Лимит сбросится в 14:28" / "… 2 дек. в 13:28" / "Resets Dec 2 at 1:28 PM"
  function parseReset(text) {
    const kwRe = /сброс|обновит|возобнов|reset|refresh|renew/gi;
    const now = new Date();
    let km;
    while ((km = kwRe.exec(text))) {
      const s = text.slice(km.index, km.index + 100);
      const tm = s.match(/(\d{1,2}):(\d{2})(?:\s*(am|pm)\b)?/i);
      if (!tm) continue;
      let h = +tm[1];
      const min = +tm[2];
      if (min > 59) continue;
      if (tm[3]) {
        if (h < 1 || h > 12) continue;
        h = (h % 12) + (/pm/i.test(tm[3]) ? 12 : 0);
      } else if (h > 23) {
        continue;
      }
      const head = s.slice(0, tm.index);
      let mon = null, day = null, m;
      const ruRe = /(\d{1,2})\s*([а-яё]{3})[а-яё]*\.?/gi;
      while ((m = ruRe.exec(head))) {
        const dv = +m[1], mv = MONTHS[m[2].toLowerCase()];
        if (mv != null && dv >= 1 && dv <= 31) { day = dv; mon = mv; break; }
      }
      if (mon == null) {
        const enMonDay = /\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})\b/gi;
        while ((m = enMonDay.exec(head))) {
          const mv = MONTHS[m[1].toLowerCase()], dv = +m[2];
          if (mv != null && dv >= 1 && dv <= 31) { mon = mv; day = dv; break; }
        }
      }
      if (mon == null) {
        const enDayMon = /\b(\d{1,2})\s+([a-z]{3})[a-z]*\.?\b/gi;
        while ((m = enDayMon.exec(head))) {
          const dv = +m[1], mv = MONTHS[m[2].toLowerCase()];
          if (mv != null && dv >= 1 && dv <= 31) { day = dv; mon = mv; break; }
        }
      }
      let d;
      if (mon != null) {
        d = new Date(now.getFullYear(), mon, day, h, min);
        if (d.getTime() < now.getTime() - 86400000) d.setFullYear(d.getFullYear() + 1);
      } else {
        d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min);
        if (/завтра|tomorrow/i.test(head) || d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
      }
      return d.getTime();
    }
    return null;
  }

  const PCT_RE = /(?:Использовано|Used)\s*(\d{1,3}(?:[.,]\d+)?)\s*%|(\d{1,3}(?:[.,]\d+)?)\s*%\s*(?:использовано|used)/i;
  const LABEL_H5 = /Текущее использование|Current usage/i;
  const LABEL_WK = /Недельный лимит|Weekly limit/i;

  // Find the label text, walk up the ancestors to the first one containing "Used N %"
  // without entering the sibling limit block; keep climbing until a reset date is found.
  function findLimitBlock(doc, labelRe, otherRe) {
    if (!doc || !doc.body) return null;
    const hud = doc.getElementById("gemini-ctx-hud");
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let n;
    let best = null;
    while ((n = walker.nextNode())) {
      if (!labelRe.test(n.nodeValue)) continue;
      if (hud && hud.contains(n)) continue;
      let el = n.parentElement;
      let found = null;
      for (let i = 0; el && i < 8; i++, el = el.parentElement) {
        const txt = el.textContent || "";
        if (otherRe.test(txt)) break;
        const pm = txt.match(PCT_RE);
        if (pm) {
          const pct = parseFloat((pm[1] || pm[2]).replace(",", "."));
          if (pct >= 0 && pct <= 100) {
            const pctVal = found ? found.pct : pct;
            const resetAt = parseReset(txt);
            found = { pct: pctVal, resetAt };
            if (resetAt != null) return found;
          }
        }
      }
      if (found && !best) best = found;
    }
    return best;
  }

  function scrapeUsage(doc) {
    const h5 = findLimitBlock(doc, LABEL_H5, LABEL_WK);
    const wk = findLimitBlock(doc, LABEL_WK, LABEL_H5);
    return h5 || wk ? { h5, wk } : null;
  }

  // Reads limits from the SSR relay-preload (<script data-bg3-relay-preload>) in /usage HTML.
  function parseUsageHtml(text) {
    if (!text || !text.includes("getUsageInfo")) return null;
    const re = /<script\b[^>]*data-bg3-relay-preload[^>]*>([\s\S]*?)<\/script>/gi;
    const POOL_TYPES = ["GXU_FIVE_HOURLY", "GXU_WEEKLY"];
    const poolsByType = Object.create(null);
    const collect = (obj, depth) => {
      if (!obj || typeof obj !== "object" || depth > 40) return;
      if (Array.isArray(obj)) { for (const v of obj) collect(v, depth + 1); return; }
      if (obj.getUsageInfo && Array.isArray(obj.getUsageInfo.pools)) {
        for (const p of obj.getUsageInfo.pools) {
          if (!p || typeof p !== "object" || !POOL_TYPES.includes(p.poolType)) continue;
          const cur = poolsByType[p.poolType] || Object.create(null);
          if (typeof p.percentageUsed === "number") cur.percentageUsed = p.percentageUsed;
          if (p.gxu && typeof p.gxu.windowRefreshesAt === "string") cur.windowRefreshesAt = p.gxu.windowRefreshesAt;
          poolsByType[p.poolType] = cur;
        }
      }
      for (const v of Object.values(obj)) collect(v, depth + 1);
    };
    let m;
    while ((m = re.exec(text))) {
      if (!m[1].includes("getUsageInfo")) continue;
      let outer;
      try { outer = JSON.parse(m[1]); } catch (_) { continue; }
      const events = outer && Array.isArray(outer.events) ? outer.events : [];
      for (const ev of events) {
        if (!ev || typeof ev.chunk !== "string" || !ev.chunk.includes("getUsageInfo")) continue;
        let s = ev.chunk.trim();
        if (s.startsWith(",")) s = s.slice(1).trim();
        if (s.startsWith("[") && !s.endsWith("]")) s += "]";
        else if (!s.startsWith("[") && s.endsWith("]")) s = "[" + s;
        try { collect(JSON.parse(s), 0); } catch (_) {}
      }
    }
    const toQuota = (p) => {
      if (!p || typeof p.percentageUsed !== "number" || !isFinite(p.percentageUsed)) return null;
      const pct = Math.max(0, Math.min(100, Math.round(p.percentageUsed * 1e8) / 1e6));
      const ts = p.windowRefreshesAt ? Date.parse(p.windowRefreshesAt) : NaN;
      return { pct, resetAt: isFinite(ts) ? ts : null };
    };
    const h5 = toQuota(poolsByType.GXU_FIVE_HOURLY);
    const wk = toQuota(poolsByType.GXU_WEEKLY);
    return h5 || wk ? { h5, wk } : null;
  }

  function normalizeAttr(raw) {
    const a = raw && typeof raw === "object" ? raw : {};
    const pendH5 = Object.assign({}, a.pendH5 || a.pend || {});
    const pendWk = Object.assign({}, a.pendWk || a.pend || {});
    return { baseline: a.baseline || null, pendH5, pendWk };
  }

  // Δ% between measurements is split across chats independently for 5h and week
  // (weights = token estimate). No turns -> "__other".
  async function applyMeasurement(m, src) {
    if (!m) return;
    return serialized(async () => {
      const now = Date.now();
      const kU = K.usage(), kA = K.attr();
      const d = await sget([kA, kU]);
      const attr = normalizeAttr(d[kA]);
      const prevUsage = d[kU] || null;
      const mergedH5 = m.h5 || (prevUsage && prevUsage.h5) || null;
      const mergedWk = m.wk || (prevUsage && prevUsage.wk) || null;
      const upd = { [kU]: { h5: mergedH5, wk: mergedWk, measuredAt: now, src } };
      const b = attr.baseline;

      const evalMetric = (prev, prevReset, cur) => {
        if (!cur) return { action: "keep", pct: prev, resetAt: prevReset };
        if (prev == null) return { action: "init", pct: cur.pct, resetAt: cur.resetAt };
        const sameWindow = !!(prevReset && cur.resetAt && Math.abs(cur.resetAt - prevReset) < 120000);
        const rolled = !sameWindow && (
          (prevReset != null && prevReset <= now) ||
          (prevReset != null && cur.resetAt != null && cur.resetAt - prevReset > 5 * 60000)
        );
        if (rolled) {
          if (cur.pct > 0) return { action: "add", d: cur.pct, pct: cur.pct, resetAt: cur.resetAt };
          return { action: "reset", d: 0, pct: 0, resetAt: cur.resetAt };
        }
        const diff = cur.pct - prev;
        if (diff < 0) return { action: "rebase", pct: cur.pct, resetAt: cur.resetAt };
        if (diff > 0) return { action: "add", d: diff, pct: cur.pct, resetAt: cur.resetAt || prevReset };
        return { action: "same", pct: prev, resetAt: cur.resetAt || prevReset };
      };

      const rH = evalMetric(b ? b.h5 : null, b ? b.h5Reset : null, m.h5);
      const rW = evalMetric(b ? b.wk : null, b ? b.wkReset : null, m.wk);

      const planAdd = (res, pend) => {
        if (res.action !== "add") return null;
        let ids = Object.keys(pend).filter((k) => pend[k] > 0);
        let weights = pend;
        if (!ids.length) { ids = [OTHER]; weights = { [OTHER]: 1 }; }
        const total = ids.reduce((s, k) => s + weights[k], 0);
        return { d: res.d, ids, weights, total };
      };

      const addH = planAdd(rH, attr.pendH5);
      const addW = planAdd(rW, attr.pendWk);
      const allIds = Array.from(new Set([...(addH ? addH.ids : []), ...(addW ? addW.ids : [])]));
      if (allIds.length) {
        const curChats = await sget(allIds.map(chatKey));
        const chatMap = {};
        for (const id of allIds) {
          chatMap[id] = curChats[chatKey(id)] || newChat();
          chatMap[id].last = now;
        }
        if (addH) {
          for (const id of addH.ids) chatMap[id].h5 += addH.d * (addH.weights[id] / addH.total);
        }
        if (addW) {
          for (const id of addW.ids) chatMap[id].wk += addW.d * (addW.weights[id] / addW.total);
        }
        for (const id of allIds) upd[chatKey(id)] = chatMap[id];
      }

      if (rH.action === "add" || rH.action === "reset") attr.pendH5 = {};
      if (rW.action === "add" || rW.action === "reset") attr.pendWk = {};
      attr.baseline = {
        h5: rH.pct,
        h5Reset: rH.resetAt,
        wk: rW.pct,
        wkReset: rW.resetAt
      };
      upd[kA] = attr;
      await sset(upd);
    });
  }

  function newChat() {
    return { h5: 0, wk: 0, turns: 0, inTok: 0, outTok: 0, first: Date.now(), last: Date.now() };
  }

  // The user opened /usage in this tab.
  function runUsageScraper() {
    let lastSig = "";
    let lastWrite = 0;
    let t = null;
    let partialTimer = null;
    const tryScrape = (allowPartial) => {
      if (!onUsagePage() || !ctxAlive()) return;
      const r = scrapeUsage(document);
      if (!r) return;
      if (!r.h5 || !r.wk) {
        if (!allowPartial) {
          if (!partialTimer) partialTimer = setTimeout(() => { partialTimer = null; tryScrape(true); }, 3000);
          return;
        }
      } else if (partialTimer) {
        clearTimeout(partialTimer);
        partialTimer = null;
      }
      const sig = JSON.stringify(r);
      if (sig === lastSig && Date.now() - lastWrite < 60000) return;
      lastSig = sig;
      lastWrite = Date.now();
      applyMeasurement(r, "/usage");
    };
    const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => tryScrape(false), 400); });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    tryScrape(false);
    return () => {
      clearTimeout(t);
      clearTimeout(partialTimer);
      mo.disconnect();
    };
  }

  // Do nothing inside frames.
  if (!IS_TOP) return;

  // =================================================================== TOP
  // Remove leftovers of the old v1 (it stored an XSRF token + request body).
  try {
    localStorage.removeItem("gemini_ctx_hud_rpc_v2");
    localStorage.removeItem("gemini_ctx_hud_v5");
  } catch (_) {}
  // Pre-2.1 builds kept limits in account-agnostic keys.
  try { store.remove(["usage", "attr", "vx"]); } catch (_) {}

  const CTX_LIMITS = [128000, 1000000, 32000];
  const S = {
    settings: { ctxLimit: 128000, collapsed: false },
    usage: null,
    vx: null,
    chat: null,
    usageErr: "",
    ctxTok: 0,
    draftTok: 0
  };

  function currentChatId() {
    const m = normPath().match(/^\/(?:app|gem\/[^/]+)\/([\w-]{6,})/);
    return m ? m[1] : null;
  }

  // ------------------------------------------------------------ DOM hooks
  const mainEditor = () =>
    document.querySelector('rich-textarea .ql-editor[contenteditable="true"], rich-textarea [contenteditable="true"]');
  // Language-independent selectors first (class / icon), aria labels as fallback.
  const isGenerating = () =>
    !!document.querySelector(
      'button.send-button.stop, button.send-button mat-icon[fonticon="stop"], button.send-button mat-icon[data-mat-icon-name="stop"], ' +
      'button[aria-label*="Stop" i], button[aria-label*="Остановить" i]'
    );
  function textOf(el) {
    const parts = el.querySelectorAll("message-content, .query-text");
    if (parts.length > 0) {
      return Array.from(parts, (p) => p.textContent || "").join("\n");
    }
    return el.textContent || "";
  }

  // ---------------------------------------------------------- turn tracking
  const seen = new WeakSet();
  let pendingTurn = null; // send detected, waiting for a new model-response
  let activeTurn = null;  // response is being generated

  function onSubmit() {
    if (!ctxAlive()) return;
    if (location.pathname !== lastPath) onRoute();
    const ed = mainEditor();
    const text = ed ? (ed.textContent || "").trim() : "";
    if (!text || isGenerating()) return;
    if (pendingTurn && Date.now() - pendingTurn.at < 1500) return; // Enter + click
    pendingTurn = { at: Date.now(), inTok: estimateTokens(text), ctxAtSend: S.ctxTok, chatId: currentChatId() };
  }

  document.addEventListener("keydown", (e) => {
    if (!ctxAlive()) return;
    if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.isComposing || e.keyCode === 229) return;
    const ed = mainEditor();
    if (!ed || !ed.contains(e.target)) return;
    onSubmit();
  }, true);

  document.addEventListener("click", (e) => {
    if (!ctxAlive()) return;
    const btn = e.target && e.target.closest && e.target.closest("button");
    if (!btn) return;
    const lbl = (btn.getAttribute("aria-label") || "").toLowerCase();
    const isSend = btn.classList.contains("send-button") || /отправить|send message/.test(lbl);
    if (!isSend || btn.disabled || btn.getAttribute("aria-disabled") === "true") return;
    if (/stop|останов/.test(lbl) || btn.classList.contains("stop") || btn.querySelector('mat-icon[fonticon="stop"]')) return;
    onSubmit();
  }, true);

  function scanResponses() {
    const list = document.querySelectorAll("model-response");
    const last = list[list.length - 1];
    const unseen = [];
    for (const el of list) {
      if (seen.has(el)) continue;
      seen.add(el);
      unseen.push(el);
    }
    // More than one new element (e.g. history loading) is not spending
    if (unseen.length === 1 && unseen[0] === last && pendingTurn && Date.now() - pendingTurn.at < 120000) {
      activeTurn = Object.assign({ el: unseen[0], lastLen: -1, lastChange: Date.now(), started: Date.now() }, pendingTurn);
      pendingTurn = null;
    }
  }

  function tickTurn() {
    if (location.pathname !== lastPath) onRoute();
    if (pendingTurn && Date.now() - pendingTurn.at > 120000) pendingTurn = null;
    const t = activeTurn;
    if (!t) return;
    if (!t.el.isConnected) { activeTurn = null; return; }
    const len = textOf(t.el).trim().length;
    const now = Date.now();
    if (len !== t.lastLen) { t.lastLen = len; t.lastChange = now; return; }
    const timedOut = now - t.started > 10 * 60000;
    if ((len > 0 && !isGenerating() && now - t.lastChange >= 2000) || timedOut) {
      activeTurn = null;
      finalizeTurn(t);
    }
  }

  async function finalizeTurn(t) {
    const id = t.chatId || currentChatId();
    if (!id) return;
    const outTok = estimateTokens(textOf(t.el));
    const w = Math.max(1, t.ctxAtSend + t.inTok + outTok);
    await serialized(async () => {
      const key = chatKey(id);
      const kA = K.attr();
      const d = await sget([key, kA]);
      const c = d[key] || newChat();
      c.turns += 1;
      c.inTok += t.inTok;
      c.outTok += outTok;
      c.last = Date.now();
      const attr = normalizeAttr(d[kA]);
      attr.pendH5[id] = (attr.pendH5[id] || 0) + w;
      attr.pendWk[id] = (attr.pendWk[id] || 0) + w;
      await sset({ [key]: c, [kA]: attr });
    });
    scheduleRefresh(4000, true);
  }

  // --------------------------------------------------------- context size
  const tokCache = new WeakMap();
  function computeContext() {
    const els = document.querySelectorAll("user-query, model-response");
    let total = 0;
    const n = els.length;
    els.forEach((el, i) => {
      const fresh = i >= n - 2; // the last two may still change
      let v = fresh ? undefined : tokCache.get(el);
      if (v === undefined) { v = estimateTokens(textOf(el)); tokCache.set(el, v); }
      total += v;
    });
    S.ctxTok = total;
  }
  function computeDraft() {
    const ed = mainEditor();
    S.draftTok = ed ? estimateTokens(ed.textContent || "") : 0;
  }

  // ------------------------------------------------------------ refreshing
  const USAGE_INTERVAL_MS = 90000;
  const USAGE_FORCE_INTERVAL_MS = 10000;
  const USAGE_DEDUP_MS = 60000;
  let usageBusy = false;
  let lastUsageFetchAt = 0;
  let refreshTimer = null;

  function requestVx(force) {
    if (!ctxAlive()) return;
    window.postMessage({ __gch: TAG, to: "main", type: "vx", force: !!force }, location.origin);
  }

  async function fetchUsage(force) {
    if (!ctxAlive() || usageBusy) return;
    if (!force && onUsagePage()) return;
    const now = Date.now();
    if (now - lastUsageFetchAt < (force ? USAGE_FORCE_INTERVAL_MS : USAGE_INTERVAL_MS)) return;
    if (!force) {
      const kU = K.usage();
      const d = await sget([kU]);
      if (d[kU] && now - d[kU].measuredAt < USAGE_DEDUP_MS) return;
    }
    usageBusy = true;
    lastUsageFetchAt = Date.now();
    try {
      const res = await fetch(location.origin + accountPrefix() + "/usage", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        redirect: "error", // expired session -> 302 to accounts.google.com: do not follow
        headers: { accept: "text/html" }
      });
      if (!res.ok) {
        S.usageErr = "HTTP " + res.status;
        render();
        return;
      }
      const parsed = parseUsageHtml(await res.text());
      if (!parsed) {
        S.usageErr = msg("errNoUsageData");
        render();
        return;
      }
      S.usageErr = "";
      await applyMeasurement(parsed, "fetch");
    } catch (err) {
      S.usageErr = String((err && err.message) || err).slice(0, 80);
      render();
    } finally {
      usageBusy = false;
    }
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin || !ctxAlive()) return;
    const d = e.data;
    if (!d || d.__gch !== TAG || d.to !== "iso" || d.type !== "vx") return;
    const r = d.res || {};
    const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
    sset({
      [K.vx()]: {
        ok: r.ok === true,
        empty: r.empty === true,
        err: typeof r.err === "string" ? r.err.slice(0, 120) : "",
        status: num(r.status),
        resetAt: num(r.resetAt),
        blocks: num(r.blocks) || 0,
        features: num(r.features) || 0,
        g1Reset: num(r.g1Reset),
        g2Reset: num(r.g2Reset),
        at: Date.now()
      }
    });
  });

  function refresh(force) {
    requestVx(force);
    fetchUsage(force);
  }
  function scheduleRefresh(ms, force) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh(force), ms);
  }

  // --------------------------------------------------------------- widget
  const ui = {};
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function bar(cls) {
    const bg = el("div", "gch-bar-bg" + (cls ? " " + cls : ""));
    const fill = el("div", "gch-bar-fill");
    bg.appendChild(fill);
    return { bg, fill };
  }
  function quotaRow(label) {
    const wrap = el("div", "gch-q-block");
    const row = el("div", "gch-q-row");
    const left = el("span", "gch-q-left");
    const name = el("span", "gch-q-name", label);
    const val = el("span", "gch-q-val", "—");
    left.append(name, val);
    const right = el("span", "gch-q-right", "");
    row.append(left, right);
    const b = bar("gch-bar-sm");
    wrap.append(row, b.bg);
    return { wrap, val, right, fill: b.fill };
  }

  function ensureHud() {
    if (ui.root && ui.root.isConnected) return;
    const root = el("div");
    root.id = "gemini-ctx-hud";

    const head = el("div", "gch-head");
    ui.ctxText = el("span", "gch-title", "");
    const ctrls = el("div", "gch-controls");
    ui.limitBtn = el("span", "gch-badge", "");
    ui.limitBtn.title = msg("tipCtxWindow");
    ui.refreshBtn = el("span", "gch-badge", "⟳");
    ui.refreshBtn.title = msg("tipRefresh");
    ui.colBtn = el("span", "gch-badge", "▾");
    ui.colBtn.title = msg("tipCollapse");
    ctrls.append(ui.limitBtn, ui.refreshBtn, ui.colBtn);
    head.append(ui.ctxText, ctrls);

    const ctxBar = bar("");
    ui.ctxFill = ctxBar.fill;
    const t75 = el("div", "gch-tick"); t75.style.left = "75%";
    const t90 = el("div", "gch-tick"); t90.style.left = "90%";
    ctxBar.bg.append(t75, t90);

    ui.body = el("div", "gch-quotas");
    ui.alert = el("div", "gch-alert", "");
    ui.h5 = quotaRow(msg("label5h"));
    ui.wk = quotaRow(msg("labelWeek"));
    ui.chat = el("div", "gch-chat", "");
    ui.status = el("div", "gch-status", "");
    ui.usageLink = el("a", "gch-link", "/usage ↗");
    ui.usageLink.target = "_blank";
    ui.usageLink.rel = "noopener noreferrer";
    ui.usageLink.title = msg("tipUsageLink");
    const foot = el("div", "gch-foot");
    foot.append(ui.status, ui.usageLink);
    ui.body.append(ui.alert, ui.h5.wrap, ui.wk.wrap, ui.chat, foot);

    root.append(head, ctxBar.bg, ui.body);
    document.body.appendChild(root);
    ui.root = root;

    ui.limitBtn.addEventListener("click", () => {
      const i = CTX_LIMITS.indexOf(S.settings.ctxLimit);
      S.settings.ctxLimit = CTX_LIMITS[(i + 1) % CTX_LIMITS.length];
      sset({ settings: S.settings });
    });
    ui.colBtn.addEventListener("click", () => {
      S.settings.collapsed = !S.settings.collapsed;
      sset({ settings: S.settings });
    });
    ui.refreshBtn.addEventListener("click", () => refresh(true));
  }

  function color(ratio) {
    return ratio >= 0.9 ? "#ef4444" : ratio >= 0.75 ? "#f59e0b" : "#3b82f6";
  }

  function renderQuota(row, q, stale) {
    if (!q) {
      row.val.textContent = "—";
      row.val.classList.remove("gch-stale");
      row.right.textContent = "";
      row.fill.style.width = "0%";
      return;
    }
    row.val.textContent = fmtPct(q.pct);
    row.val.classList.toggle("gch-stale", stale);
    const now = Date.now();
    row.right.textContent = q.resetAt && q.resetAt > now ? msg("resetLine", [fmtClock(q.resetAt), fmtLeft(q.resetAt - now)]) : "";
    row.fill.style.width = Math.min(100, q.pct) + "%";
    row.fill.style.background = color(q.pct / 100);
  }

  function render() {
    ensureHud();
    const now = Date.now();
    const st = S.settings;
    const limit = st.ctxLimit > 0 ? st.ctxLimit : 128000;

    // context
    const total = S.ctxTok + S.draftTok;
    const ratio = total / limit;
    ui.ctxText.textContent = msg("ctxTitle", [fmtTok(total), fmtTok(limit), Math.round(ratio * 100)]);
    ui.ctxText.title = msg("tipCtx", [fmtTok(S.ctxTok), fmtTok(S.draftTok)]);
    ui.ctxFill.style.width = Math.min(100, ratio * 100).toFixed(1) + "%";
    ui.ctxFill.style.background = color(ratio);
    ui.limitBtn.textContent = fmtTok(limit);

    ui.body.style.display = st.collapsed ? "none" : "flex";
    ui.colBtn.textContent = st.collapsed ? "▴" : "▾";

    // limits
    const u = S.usage;
    const stale = !u || now - u.measuredAt > 15 * 60000;
    let h5 = u && u.h5 ? Object.assign({}, u.h5) : null;
    let wk = u && u.wk ? Object.assign({}, u.wk) : null;
    if (h5 && h5.resetAt && h5.resetAt <= now) h5 = { pct: 0, resetAt: null }; // window has reset
    if (wk && wk.resetAt && wk.resetAt <= now) wk = { pct: 0, resetAt: null };
    renderQuota(ui.h5, h5, stale);
    renderQuota(ui.wk, wk, stale);

    // exhaustion: VxUbXb [4] + blocks, or 100% on /usage
    const vx = S.vx;
    let alert = "";
    if (wk && wk.pct >= 100) {
      alert = wk.resetAt ? msg("alertWeekUntil", [fmtClock(wk.resetAt)]) : msg("alertWeek");
    } else if (vx && vx.ok && vx.resetAt && vx.resetAt > now && vx.blocks > 0) {
      alert = msg("alertUntil", [fmtClock(vx.resetAt)]);
    } else if (h5 && h5.pct >= 100) {
      alert = h5.resetAt ? msg("alertUntil", [fmtClock(h5.resetAt)]) : msg("alert");
    }
    ui.alert.textContent = alert;
    ui.alert.style.display = alert ? "block" : "none";
    ui.alert.title = (vx && vx.ok && !vx.empty)
      ? msg("tipVx", [vx.status, vx.blocks, vx.features])
      : "";

    // chat
    const id = currentChatId();
    if (!id) {
      ui.chat.textContent = msg("chatNone");
      ui.chat.title = "";
    } else {
      const c = S.chat || newChat();
      ui.chat.textContent = msg("chatLine", [fmtPct(c.h5), fmtPct(c.wk), fmtTurns(c.turns)]);
      ui.chat.title = msg("tipChat", [fmtTok(c.inTok), fmtTok(c.outTok)]);
    }

    // status
    let status = u ? msg("statusAgo", [fmtAgo(now - u.measuredAt)]) : msg("statusLoading");
    if (S.usageErr) status += ` · /usage: ${S.usageErr}`;
    if (vx && !vx.ok && vx.err) status += ` · VxUbXb: ${vx.err}`;
    ui.status.textContent = status;
    ui.status.title = status;
    ui.usageLink.href = location.origin + accountPrefix() + "/usage";
  }

  // --------------------------------------------------------------- storage
  let chatIdLoaded = null;
  async function loadChat() {
    const id = currentChatId();
    chatIdLoaded = id;
    if (!id) { S.chat = null; return; }
    const d = await sget([chatKey(id)]);
    if (chatIdLoaded === id) S.chat = d[chatKey(id)] || null;
  }

  function applySettings(raw) {
    if (!raw || typeof raw !== "object") return;
    if (typeof raw.ctxLimit === "number" && raw.ctxLimit > 0) S.settings.ctxLimit = raw.ctxLimit;
    if (typeof raw.collapsed === "boolean") S.settings.collapsed = raw.collapsed;
  }

  if (ctxAlive() && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== "local" || !ctxAlive()) return;
      if (ch.settings) applySettings(ch.settings.newValue);
      const kV = K.vx(), kU = K.usage();
      if (ch[kV]) S.vx = ch[kV].newValue || null;
      if (ch[kU]) {
        S.usage = ch[kU].newValue || null;
        S.usageErr = "";
      }
      const id = currentChatId();
      if (id && ch[chatKey(id)]) S.chat = ch[chatKey(id)].newValue || null;
      render();
    });
  }

  // ------------------------------------------------------------- lifecycle
  let lastPath = location.pathname;
  let domTimer = null;
  let draftTimer = null;
  let usageScraperStop = null;
  let tickTimer = null;
  let renderTimer = null;
  let refreshInterval = null;

  function stopAll() {
    clearInterval(tickTimer);
    clearInterval(renderTimer);
    clearInterval(refreshInterval);
    clearTimeout(domTimer);
    clearTimeout(draftTimer);
    clearTimeout(refreshTimer);
    if (usageScraperStop) { usageScraperStop(); usageScraperStop = null; }
    mo.disconnect();
  }

  function onRoute() {
    lastPath = location.pathname;
    const curId = currentChatId();
    // switched chat: a pending send is not ours (except /app -> /app/<id>)
    if (pendingTurn && pendingTurn.chatId && pendingTurn.chatId !== curId) pendingTurn = null;
    if (activeTurn && !activeTurn.chatId && curId) activeTurn.chatId = curId;
    if (onUsagePage() && !usageScraperStop) usageScraperStop = runUsageScraper();
    if (!onUsagePage() && usageScraperStop) { usageScraperStop(); usageScraperStop = null; }
    loadChat().then(render);
  }

  function onDom() {
    if (!ctxAlive()) { stopAll(); return; }
    if (location.pathname !== lastPath) onRoute();
    scanResponses();
    computeContext();
    computeDraft();
    render();
  }

  const mo = new MutationObserver((muts) => {
    if (!ctxAlive()) { stopAll(); return; }
    if (ui.root && muts.every((m) => ui.root.contains(m.target))) return;
    if (domTimer) return;
    domTimer = setTimeout(() => { domTimer = null; onDom(); }, 700);
  });

  document.addEventListener("input", (e) => {
    if (!ctxAlive()) return;
    const ed = mainEditor();
    if (!ed || !ed.contains(e.target)) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { computeDraft(); render(); }, 300);
  }, true);

  tickTimer = setInterval(() => {
    if (!ctxAlive()) { stopAll(); return; }
    if (location.pathname !== lastPath) onRoute();
    tickTurn();
  }, 1000);
  renderTimer = setInterval(() => {
    if (!ctxAlive()) { stopAll(); return; }
    render();
  }, 30000); // countdown
  refreshInterval = setInterval(() => {
    if (!ctxAlive()) { stopAll(); return; }
    if (!document.hidden) refresh(false);
  }, 5 * 60000);
  document.addEventListener("visibilitychange", () => {
    if (!ctxAlive()) { stopAll(); return; }
    if (!document.hidden) scheduleRefresh(1500, false);
  });

  (async () => {
    const d = await sget(["settings", K.usage(), K.vx()]);
    applySettings(d.settings);
    S.usage = d[K.usage()] || null;
    S.vx = d[K.vx()] || null;
    // Everything already on the page at load is history, not spending.
    document.querySelectorAll("model-response").forEach((e) => seen.add(e));
    mo.observe(document.body, { childList: true, subtree: true });
    onRoute();
    onDom();
    scheduleRefresh(3000, false);
  })();
})();
