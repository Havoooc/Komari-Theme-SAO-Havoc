/** Single store coordinating __EARLY_DATA__.routes_all, /routes/api?kind=all, MutationObserver, and poll interval. */

const POLL_INTERVAL_MS = 180_000;
const MIN_REFRESH_GAP_MS = 60_000;

const INTERNAL_SELECTORS = [
  ".sao-tile-cell",
  ".sao-net-console",
  ".sao-mob-head-bill",
  ".sao-mob-remain",
  ".sao-region-all",
  ".sao-hm-card",
  ".sao-hm-tip",
  ".sao-rt-chip",
  ".sao-rt-carrier-dot",
  ".sao-cur-flag",
  ".sao-offline-badge",
];

function matchesInternal(el) {
  return INTERNAL_SELECTORS.some((sel) => Boolean(el?.matches?.(sel) || el?.closest?.(sel)));
}

export function isInternalMutation(mutations) {
  return mutations.every((m) => {
    const el = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
    if (el && matchesInternal(el)) return true;
    if (m.type === "childList") {
      const nodes = [...(m.addedNodes || []), ...(m.removedNodes || [])];
      return nodes.length > 0 && nodes.every((n) => n?.nodeType === 1 && matchesInternal(n));
    }
    return false;
  });
}

export function normalizeCombinedPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  if ("routes" in payload || "traffic" in payload || "backup" in payload) {
    return {
      routes: payload.routes && typeof payload.routes === "object" ? payload.routes : {},
      trafficDays: payload.traffic?.days && typeof payload.traffic.days === "object" ? payload.traffic.days : null,
      backup: payload.backup && typeof payload.backup === "object" ? payload.backup : null,
    };
  }
  return { routes: payload, trafficDays: null, backup: null };
}

export function createSaoStore(env = {}) {
  const doc = env.document || globalThis.document;
  const win = env.window || globalThis.window || globalThis;
  const fetchFn = env.fetch || globalThis.fetch;
  const nowFn = env.now || (() => Date.now());
  const raf = env.requestAnimationFrame || globalThis.requestAnimationFrame || ((cb) => cb());

  const state = {
    routeData: {},
    trafficDays: null,
    backupData: null,
    lastFetchTs: 0,
    earlyConsumed: false,
    inFlight: null,
  };

  const dataListeners = new Set();
  const domListeners = new Set();
  let observer = null;
  let timerId = null;
  let onVisibilityChange = null;
  let rafQueued = false;

  const notifyData = () => {
    for (const fn of dataListeners) fn(state);
  };

  const notifyDom = () => {
    for (const fn of domListeners) fn(state);
  };

  async function refresh(force = false) {
    if (!force && doc?.hidden) return;
    const now = nowFn();
    if (!force && state.lastFetchTs > 0 && now - state.lastFetchTs < MIN_REFRESH_GAP_MS) {
      notifyDom();
      return;
    }
    if (state.inFlight) return state.inFlight;

    state.inFlight = (async () => {
      try {
        let raw = null;
        if (!state.earlyConsumed && win?.__EARLY_DATA__?.routes_all) {
          state.earlyConsumed = true;
          raw = await win.__EARLY_DATA__.routes_all;
        }
        state.earlyConsumed = true;
        if (!raw && typeof fetchFn === "function") {
          const res = await fetchFn("/routes/api?kind=all", {
            credentials: "include",
            cache: "no-store",
            headers: { Accept: "application/json" },
          });
          if (res?.ok) raw = await res.json();
        }
        const normalized = normalizeCombinedPayload(raw);
        if (normalized) {
          state.routeData = normalized.routes;
          state.trafficDays = normalized.trafficDays;
          state.backupData = normalized.backup;
          state.lastFetchTs = nowFn();
          notifyData();
        }
      } catch {}
      notifyDom();
    })();

    try {
      await state.inFlight;
    } finally {
      state.inFlight = null;
    }
  }

  function start() {
    if (observer || timerId) return;
    const target = doc?.getElementById?.("root") || doc?.body;
    const makeObserver = env.createObserver || (typeof MutationObserver === "function" ? (cb) => new MutationObserver(cb) : null);
    if (makeObserver && target) {
      observer = makeObserver((mutations) => {
        if (doc?.hidden || isInternalMutation(mutations)) return;
        if (!rafQueued) {
          rafQueued = true;
          raf(() => {
            rafQueued = false;
            notifyDom();
          });
        }
      });
      observer.observe(target, { childList: true, subtree: true, characterData: true });
    }

    onVisibilityChange = () => {
      if (!doc.hidden) refresh(false);
    };
    doc?.addEventListener?.("visibilitychange", onVisibilityChange);

    notifyDom();
    refresh(true);
    timerId = setInterval(() => {
      if (!doc?.hidden) refresh(false);
    }, POLL_INTERVAL_MS);
  }

  function stop() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (onVisibilityChange) {
      doc?.removeEventListener?.("visibilitychange", onVisibilityChange);
      onVisibilityChange = null;
    }
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  return {
    getState: () => state,
    subscribeData(fn) {
      dataListeners.add(fn);
      return () => dataListeners.delete(fn);
    },
    subscribeDom(fn) {
      domListeners.add(fn);
      return () => domListeners.delete(fn);
    },
    refresh,
    start,
    stop,
  };
}
