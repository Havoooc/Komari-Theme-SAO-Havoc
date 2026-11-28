/** DOM view for Plan A top-nav summary bar, status-first KPI strip, trends header, and route legend popover. */

import {
  classifyExpiryDays,
  classifyUsageLevel,
  escapeHtml,
  formatBytes,
  parseBytesText,
} from "./sao-format.js";

function shortNodeName(fullTitle) {
  const s = String(fullTitle || "").trim();
  if (!s) return "--";
  const part = s.split(/[｜|]/)[0].trim();
  return part || s;
}

function parseDaysNumber(text) {
  const m = String(text || "").match(/(\d+)\s*天/);
  return m ? parseInt(m[1], 10) : NaN;
}

function translateLoadRating(raw) {
  const t = String(raw || "").trim().toUpperCase();
  if (t.includes("HEAVY")) return "繁忙";
  if (t.includes("ACTIVE") || t.includes("BUSY")) return "活跃";
  if (t.includes("MODERATE") || t.includes("NORMAL")) return "适中";
  if (t.includes("LIGHT")) return "轻载";
  if (t.includes("IDLE")) return "空闲";
  return t || "实时";
}

function flashScrollTo(el) {
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("is-sao-flash");
  void el.offsetWidth;
  el.classList.add("is-sao-flash");
  setTimeout(() => el.classList.remove("is-sao-flash"), 1900);
}

function collectClusterSnapshot(doc) {
  const desktopCards = [...doc.querySelectorAll(".server-card")].filter((c) => c.offsetParent !== null);
  const mobileCards = [...doc.querySelectorAll(".compact-node-card")].filter((c) => c.offsetParent !== null);
  const cards = desktopCards.length > 0 ? desktopCards : mobileCards.length > 0 ? mobileCards : [...doc.querySelectorAll(".server-card, .compact-node-card")];

  const total = cards.length;
  const offlineNodes = [];
  let maxQuota = null;
  let minExpiry = null;

  for (const card of cards) {
    const title = (card.querySelector(".server-card-title-link, .compact-node-title")?.textContent || "").trim();
    const isOff = card.classList.contains("is-offline");
    if (isOff) offlineNodes.push({ title, card });

    const quotaUsageText = (
      card.querySelector(".traffic-quota-usage, .compact-node-traffic-value")?.textContent || ""
    ).trim();
    if (quotaUsageText.includes("/")) {
      const [usedStr, totalStr] = quotaUsageText.split("/");
      const usedB = parseBytesText(usedStr);
      const totalB = parseBytesText(totalStr);
      if (totalB > 0) {
        const pct = Math.min(100, Math.round((usedB / totalB) * 100));
        if (!maxQuota || pct > maxQuota.pct) {
          maxQuota = { title, shortName: shortNodeName(title), pct, usageText: quotaUsageText };
        }
      }
    }

    let expText = "";
    for (const meta of card.querySelectorAll(".server-card-footer .server-card-meta")) {
      const txt = meta.textContent || "";
      if (txt.includes("到期")) {
        expText = txt;
        break;
      }
    }
    if (!expText) {
      const billTile = card.querySelector('.compact-node-info-tile[aria-label="费用到期"]');
      if (billTile) {
        const rows = billTile.querySelectorAll(".compact-node-info-row");
        expText = rows[0]?.textContent || "";
      }
    }
    const expDays = parseDaysNumber(expText);
    if (Number.isFinite(expDays)) {
      if (!minExpiry || expDays < minExpiry.days) {
        minExpiry = { title, shortName: shortNodeName(title), days: expDays };
      }
    }
  }

  const rateEls = doc.querySelectorAll(".mao-hero-side .mao-realtime-chart-rates");
  const upText = (rateEls[0]?.textContent || "").replace(/^↑\s*/, "").trim() || "--";
  const dnText = (rateEls[1]?.textContent || "").replace(/^↓\s*/, "").trim() || "--";
  const loadRatingRaw = doc.querySelector(".mao-hero-side .overview-card-rating.is-bandwidth-badge")?.textContent || "";
  const loadLabel = translateLoadRating(loadRatingRaw);

  return {
    total,
    online: Math.max(0, total - offlineNodes.length),
    offlineNodes,
    cards,
    upText,
    dnText,
    loadLabel,
    maxQuota,
    minExpiry,
  };
}

function summarizeBackup(backupData) {
  if (!backupData || typeof backupData !== "object") {
    return { label: "待同步", sub: "未检测到周备份记录", level: "neutral" };
  }
  const hist = backupData.history && typeof backupData.history === "object" ? backupData.history : {};
  const keys = Object.keys(hist).sort();
  const lastKey = keys[keys.length - 1];
  const lastRec = lastKey ? hist[lastKey] : null;
  if (lastRec?.status === "failed" || backupData.backed_up_this_week === false) {
    return {
      label: "备份异常",
      sub: lastKey ? `失败 ${lastKey.slice(5)}` : "本周未同步",
      level: "crit",
    };
  }
  const streak = Number(backupData.streak_weeks) || 0;
  if (streak > 0 || lastRec?.status === "ok" || backupData.backed_up_this_week) {
    return {
      label: streak > 0 ? `连续 ${streak} 周` : "本周已备份",
      sub: lastKey ? `最近 ${lastKey.slice(5)}` : "GDrive 正常",
      level: "ok",
    };
  }
  return { label: "待同步", sub: "等待周期备份", level: "neutral" };
}

export function createDashboardView({ document: doc = document } = {}) {
  let routeTipListenersBound = false;

  function syncGreetingA11y() {
    for (const layer of doc.querySelectorAll(".mao-hero-greeting .dia-sweep-layer")) {
      if (layer.getAttribute("aria-hidden") !== "true") {
        layer.setAttribute("aria-hidden", "true");
      }
    }
  }

  function syncTrendsSideTitle() {
    const titleEl = doc.querySelector(".mao-hero-side .mao-progress-title");
    if (!titleEl) return;
    if (!titleEl.querySelector(".sao-side-title")) {
      const span = doc.createElement("span");
      span.className = "sao-side-title";
      span.textContent = "全站实时带宽走势";
      titleEl.appendChild(span);
    }
  }

  function syncNavSummary(snap, hmSummary) {
    const barInner = doc.querySelector(".mao-top-nav-bar > div");
    if (!barInner || snap.total === 0) return;
    let navEl = barInner.querySelector(":scope > .sao-nav-summary");
    if (!navEl) {
      navEl = doc.createElement("div");
      navEl.className = "sao-nav-summary";
      const rightAnchor = barInner.lastElementChild;
      if (rightAnchor) barInner.insertBefore(navEl, rightAnchor);
      else barInner.appendChild(navEl);
      navEl.addEventListener("click", (e) => {
        if (e.target.closest("[data-sao-nav-off]")) {
          const off = doc.querySelector(".server-card.is-offline, .compact-node-card.is-offline");
          flashScrollTo(off);
        }
      });
    }

    const todayStr = hmSummary?.todayBytes > 0 ? formatBytes(hmSummary.todayBytes) : "--";
    const expStr = snap.minExpiry ? `${snap.minExpiry.days} 天` : "--";
    const expLevel = snap.minExpiry ? classifyExpiryDays(snap.minExpiry.days) : "ok";
    const isCrit = snap.offlineNodes.length > 0;
    const offTitle = snap.offlineNodes[0]?.title || "";
    const sig = `${snap.online}|${snap.total}|${offTitle}|${snap.upText}|${snap.dnText}|${todayStr}|${expStr}|${expLevel}`;
    if (navEl.dataset.sig === sig) return;
    navEl.dataset.sig = sig;

    const statusTag = isCrit
      ? `<button type="button" class="sao-nav-pill is-crit" data-sao-nav-off="1" title="定位到 ${escapeHtml(offTitle)}"><i aria-hidden="true"></i>${snap.online}/${snap.total} 在线 · ${escapeHtml(shortNodeName(offTitle))} 离线</button>`
      : `<span class="sao-nav-pill is-ok"><i aria-hidden="true"></i>${snap.online}/${snap.total} 在线</span>`;

    navEl.innerHTML =
      `${statusTag}` +
      `<span class="sao-nav-sep" aria-hidden="true"></span>` +
      `<span class="sao-nav-metric tabular">↑ ${escapeHtml(snap.upText)} · ↓ ${escapeHtml(snap.dnText)}</span>` +
      `<span class="sao-nav-sep" aria-hidden="true"></span>` +
      `<span class="sao-nav-metric tabular">今日 ${escapeHtml(todayStr)}</span>` +
      `<span class="sao-nav-sep" aria-hidden="true"></span>` +
      `<span class="sao-nav-metric tabular is-exp-${expLevel}">最近到期 ${escapeHtml(expStr)}</span>`;
  }

  function syncKpiStrip(snap, hmSummary, backupInfo) {
    const dash = doc.querySelector(".home-dashboard");
    if (!dash || snap.total === 0) return;
    let strip = dash.querySelector(":scope > .sao-kpi-strip");
    if (!strip) {
      strip = doc.createElement("section");
      strip.className = "sao-kpi-strip";
      strip.setAttribute("aria-label", "集群关键状态");
      dash.appendChild(strip);
      strip.addEventListener("click", (e) => {
        if (e.target.closest("[data-sao-jump-offline]")) {
          const target = [...doc.querySelectorAll(".server-card.is-offline, .compact-node-card.is-offline")].find((el) => el.offsetParent !== null) ||
            doc.querySelector(".server-card.is-offline, .compact-node-card.is-offline");
          flashScrollTo(target);
        } else if (e.target.closest("[data-sao-jump-trends]")) {
          flashScrollTo(doc.querySelector(".mao-dashboard-hero"));
        }
      });
    }

    const bk = summarizeBackup(backupInfo);
    const todayStr = hmSummary?.todayBytes > 0 ? formatBytes(hmSummary.todayBytes) : "--";
    const weekStr = hmSummary?.weekBytes > 0 ? formatBytes(hmSummary.weekBytes) : "--";
    const qName = snap.maxQuota ? snap.maxQuota.shortName : "--";
    const qPct = snap.maxQuota ? snap.maxQuota.pct : 0;
    const qLevel = snap.maxQuota ? classifyUsageLevel(qPct) : "ok";
    const qSub = snap.maxQuota ? snap.maxQuota.usageText : "暂无配额数据";
    const expStr = snap.minExpiry ? `${snap.minExpiry.days} 天` : "--";
    const expLevel = snap.minExpiry ? classifyExpiryDays(snap.minExpiry.days) : "ok";
    const expSub = snap.minExpiry ? `${snap.minExpiry.shortName}` : "暂无到期信息";
    const offNames = snap.offlineNodes.map((n) => n.title).join("、");

    const sig = `${snap.online}|${snap.total}|${offNames}|${snap.upText}|${snap.dnText}|${snap.loadLabel}|${todayStr}|${weekStr}|${qName}|${qPct}|${qSub}|${expStr}|${expSub}|${expLevel}|${bk.label}|${bk.sub}|${bk.level}`;
    if (strip.dataset.sig === sig) return;
    strip.dataset.sig = sig;

    const segs = snap.cards
      .map((c) => `<i class="${c.classList.contains("is-offline") ? "is-crit" : "is-ok"}"></i>`)
      .join("");
    const statusLevel = snap.offlineNodes.length > 0 ? "crit" : "ok";
    const offlineAction = snap.offlineNodes.length > 0
      ? `<button type="button" class="sao-kpi-jump" data-sao-jump-offline="1" title="定位到 ${escapeHtml(offNames)}">定位 ${escapeHtml(shortNodeName(snap.offlineNodes[0].title))} ▾</button>`
      : `<span class="sao-kpi-sub">全部节点正常在线</span>`;

    strip.innerHTML =
      `<div class="sao-kpi-card is-${statusLevel}">` +
        `<div class="sao-kpi-head"><span class="sao-kpi-label">节点状态</span><span class="sao-kpi-segs" aria-hidden="true">${segs}</span></div>` +
        `<div class="sao-kpi-val tabular">${snap.online} / ${snap.total} <span>在线</span></div>` +
        offlineAction +
      `</div>` +
      `<div class="sao-kpi-card">` +
        `<div class="sao-kpi-head"><span class="sao-kpi-label">实时吞吐</span><span class="sao-kpi-tag">${escapeHtml(snap.loadLabel)}</span></div>` +
        `<div class="sao-kpi-val sao-kpi-rates tabular"><span class="is-up">↑ ${escapeHtml(snap.upText)}</span><span class="is-dn">↓ ${escapeHtml(snap.dnText)}</span></div>` +
        `<div class="sao-kpi-sub">全站实时上下行合计</div>` +
      `</div>` +
      `<button type="button" class="sao-kpi-card is-clickable" data-sao-jump-trends="1">` +
        `<div class="sao-kpi-head"><span class="sao-kpi-label">今日流量</span><span class="sao-kpi-link">趋势 ▾</span></div>` +
        `<div class="sao-kpi-val tabular">${escapeHtml(todayStr)}</div>` +
        `<div class="sao-kpi-sub tabular">本周 ${escapeHtml(weekStr)}</div>` +
      `</button>` +
      `<div class="sao-kpi-card is-${qLevel}">` +
        `<div class="sao-kpi-head"><span class="sao-kpi-label">最高配额</span><span class="sao-kpi-dot is-${qLevel}" aria-hidden="true"></span></div>` +
        `<div class="sao-kpi-val tabular">${escapeHtml(qName)} · ${qPct}%</div>` +
        `<div class="sao-kpi-sub tabular">${escapeHtml(qSub)}</div>` +
      `</div>` +
      `<div class="sao-kpi-card is-${expLevel}">` +
        `<div class="sao-kpi-head"><span class="sao-kpi-label">最近到期</span><span class="sao-kpi-dot is-${expLevel}" aria-hidden="true"></span></div>` +
        `<div class="sao-kpi-val tabular">${escapeHtml(expStr)}</div>` +
        `<div class="sao-kpi-sub">${escapeHtml(expSub)}</div>` +
      `</div>` +
      `<div class="sao-kpi-card is-${bk.level}">` +
        `<div class="sao-kpi-head"><span class="sao-kpi-label">云备份</span><span class="sao-kpi-dot is-${bk.level}" aria-hidden="true"></span></div>` +
        `<div class="sao-kpi-val">${escapeHtml(bk.label)}</div>` +
        `<div class="sao-kpi-sub">${escapeHtml(bk.sub)}</div>` +
      `</div>`;
  }

  function syncRouteLegend() {
    const actions = doc.querySelector(".mao-cluster-card .mao-section-header-actions");
    if (!actions) return;
    if (!actions.querySelector(".sao-route-legend")) {
      const wrap = doc.createElement("div");
      wrap.className = "sao-route-legend";
      wrap.innerHTML =
        `<button type="button" class="sao-route-legend-btn" aria-expanded="false" title="查看线路与延迟阈值说明">?</button>` +
        `<div class="sao-route-legend-pop" role="dialog" aria-label="线路与阈值说明" hidden>` +
          `<div class="sao-rl-title">三网去/回程与阈值说明</div>` +
          `<div class="sao-rl-row"><span>↗ 去程</span>国内探测点 → VPS；<span>↙ 回程</span>VPS → 国内</div>` +
          `<div class="sao-rl-badges"><em class="is-exc">CN2/9929/CMIN2/直连</em><em class="is-good">CMI</em><em class="is-std">163/4837</em></div>` +
          `<div class="sao-rl-row"><span>延迟告警</span>国内 ≥60/120ms · 海外 ≥200/300ms</div>` +
          `<div class="sao-rl-row"><span>丢包告警</span>&gt;2% 橙色关注 · &gt;5% 红色告警</div>` +
        `</div>`;
      const sortEl = actions.querySelector(".home-sort");
      if (sortEl) actions.insertBefore(wrap, sortEl);
      else actions.appendChild(wrap);

      const btn = wrap.querySelector(".sao-route-legend-btn");
      const pop = wrap.querySelector(".sao-route-legend-pop");
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextOpen = pop.hidden;
        pop.hidden = !nextOpen;
        btn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
      });
    }

    if (!routeTipListenersBound) {
      routeTipListenersBound = true;
      doc.addEventListener("click", (e) => {
        if (!e.target.closest(".sao-route-legend")) {
          const pop = doc.querySelector(".sao-route-legend-pop");
          const btn = doc.querySelector(".sao-route-legend-btn");
          if (pop && !pop.hidden) {
            pop.hidden = true;
            btn?.setAttribute("aria-expanded", "false");
          }
        }
      });
      doc.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          const pop = doc.querySelector(".sao-route-legend-pop");
          const btn = doc.querySelector(".sao-route-legend-btn");
          if (pop && !pop.hidden) {
            pop.hidden = true;
            btn?.setAttribute("aria-expanded", "false");
          }
        }
      });
    }
  }

  function render(state, hmSummary) {
    syncGreetingA11y();
    syncTrendsSideTitle();
    const snap = collectClusterSnapshot(doc);
    syncNavSummary(snap, hmSummary);
    syncKpiStrip(snap, hmSummary, state?.backupData ?? hmSummary?.backup);
    syncRouteLegend();
  }

  return { render };
}