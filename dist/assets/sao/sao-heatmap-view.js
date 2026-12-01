/** DOM view for the hero traffic consumption heatmap and 38-week Google Drive backup track. */

import { escapeHtml, formatBytes, formatCstTimestamp, parseBytesText } from "./sao-format.js";
import {
  DAYS,
  WEEKS,
  WEEKDAYS_ZH,
  buildCalendarSlots,
  buildMonthLabels,
  computeHeatmapLevels,
  loadTrafficHistory,
  mergeTodayTotal,
  mergeTrafficArchiveDays,
  saveTrafficHistory,
} from "./sao-heatmap-model.js";

function readDomTodayTrafficBytes(doc = document) {
  for (const card of doc.querySelectorAll(".mao-dashboard-hero .mao-stat-grid .mao-stat-card")) {
    const text = card.textContent || "";
    if (text.includes("今日流量") || text.toLowerCase().includes("today")) {
      const b = parseBytesText(text);
      if (b > 0) return b;
    }
  }
  return 0;
}

export function createHeatmapView({ document: doc = document, window: win = window, storage = globalThis.localStorage } = {}) {
  let currentMode = "daily";
  let dailyMap = loadTrafficHistory(storage);
  let backupData = null;
  let lastDomSyncTs = 0;
  let tipEl = null;
  let resizeObserver = null;

  function ensureTooltip() {
    if (tipEl && doc.body.contains(tipEl)) return tipEl;
    tipEl = doc.createElement("div");
    tipEl.className = "sao-hm-tip";
    tipEl.setAttribute("role", "tooltip");
    doc.body.appendChild(tipEl);
    return tipEl;
  }

  function showTooltip(target, html) {
    if (!html) return;
    const tip = ensureTooltip();
    tip.innerHTML = html;
    tip.classList.add("is-show");
    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const preferBelow = target.classList.contains("sao-hm-bk-dot");
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    let top = preferBelow ? rect.bottom + 8 : rect.top - tipRect.height - 8;
    if (left < 8) left = 8;
    if (left + tipRect.width > win.innerWidth - 8) left = Math.max(8, win.innerWidth - tipRect.width - 8);
    if (!preferBelow && top < 8) top = rect.bottom + 8;
    if (preferBelow && top + tipRect.height > win.innerHeight - 8) top = rect.top - tipRect.height - 8;
    if (top < 8) top = 8;
    if (top + tipRect.height > win.innerHeight - 8) top = Math.max(8, win.innerHeight - tipRect.height - 8);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function hideTooltip() {
    if (tipEl) tipEl.classList.remove("is-show");
  }

  function syncDomTodayOnly() {
    const { map, changed } = mergeTodayTotal(dailyMap, readDomTodayTrafficBytes(doc));
    if (changed) {
      dailyMap = map;
      saveTrafficHistory(dailyMap, storage);
    }
    return changed;
  }

  function applyRemoteState({ trafficDays, backup }) {
    let changed = false;
    if (trafficDays) {
      const merged = mergeTrafficArchiveDays(dailyMap, trafficDays);
      if (merged.changed) {
        dailyMap = merged.map;
        saveTrafficHistory(dailyMap, storage);
        changed = true;
      }
    }
    if (backup && typeof backup === "object") {
      backupData = backup;
      changed = true;
    }
    if (changed) render();
  }

  function render() {
    const card = doc.querySelector(".sao-hm-card");
    if (!card) return;
    syncDomTodayOnly();
    const { slots, todayKey } = buildCalendarSlots(dailyMap);

    const weeklyTotals = Array.from({ length: WEEKS }, () => ({ up: 0, down: 0, total: 0, start: "", end: "" }));
    for (const s of slots) {
      const w = weeklyTotals[s.weekIndex];
      if (!w.start) w.start = s.key;
      w.end = s.key;
      if (!s.isFuture) {
        w.up += s.up;
        w.down += s.down;
        w.total += s.total;
      }
    }

    let runningTotal = 0;
    const cumulativeTotals = slots.map((s) => {
      if (!s.isFuture) runningTotal += s.total;
      return runningTotal;
    });

    const activeValues =
      currentMode === "weekly"
        ? slots.map((s) => (s.isFuture ? 0 : weeklyTotals[s.weekIndex].total))
        : currentMode === "cumulative"
          ? slots.map((s, idx) => (s.isFuture ? 0 : cumulativeTotals[idx]))
          : slots.map((s) => (s.isFuture ? 0 : s.total));
    const getLv = computeHeatmapLevels(activeValues);

    const subEl = card.querySelector(".sao-hm-sub");
    const summaryEl = card.querySelector(".sao-hm-summary");
    const todaySlot = slots.find((s) => s.key === todayKey);
    const todayTotal = todaySlot ? todaySlot.total : 0;

    let activeDays = 0;
    let peakSlot = null;
    for (const s of slots) {
      if (!s.isFuture && s.total > 0) {
        activeDays += 1;
        if (!peakSlot || s.total > peakSlot.total) peakSlot = s;
      }
    }

    if (currentMode === "weekly") {
      const peakWeek = weeklyTotals.reduce((best, w, idx) => (w.total > best.total ? { ...w, idx } : best), { total: -1, idx: 0 });
      subEl.textContent = `近 ${WEEKS} 周每周汇总 · 今日已用 ${formatBytes(todayTotal)}`;
      summaryEl.innerHTML =
        peakWeek.total > 0
          ? `峰值周：<strong>${escapeHtml(peakWeek.start.slice(5))} ~ ${escapeHtml(peakWeek.end.slice(5))} · ${escapeHtml(formatBytes(peakWeek.total))}</strong> · 共活跃 ${activeDays} 天`
          : `今日实时：<strong>${escapeHtml(formatBytes(todayTotal))}</strong> · 等待更多周数据累积`;
    } else if (currentMode === "cumulative") {
      subEl.textContent = `统计期累计总流量 ${formatBytes(runningTotal)} · 含全站上行与下行`;
      summaryEl.innerHTML = `近 ${WEEKS} 周累计：<strong>${escapeHtml(formatBytes(runningTotal))}</strong> · 今日新增 <strong>${escapeHtml(formatBytes(todayTotal))}</strong>`;
    } else {
      subEl.textContent = `近 ${WEEKS} 周每日总流量 · 今日已用 ${formatBytes(todayTotal)}`;
      summaryEl.innerHTML =
        peakSlot && peakSlot.total > 0
          ? `峰值日：<strong>${escapeHtml(peakSlot.key)} · ${escapeHtml(formatBytes(peakSlot.total))}</strong> · 共活跃 ${activeDays} 天`
          : `今日已用：<strong>${escapeHtml(formatBytes(todayTotal))}</strong> · 历史每日数据将持续自动累积`;
    }

    card.querySelectorAll(".sao-hm-tab").forEach((btn) => {
      const isActive = btn.dataset.mode === currentMode;
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-selected", isActive ? "true" : "false");
    });

    const bkHistory = backupData?.history && typeof backupData.history === "object" ? backupData.history : {};
    const bkTrackEl = card.querySelector(".sao-hm-bk-track");
    if (bkTrackEl) {
      if (bkTrackEl.children.length !== WEEKS) {
        const frag = doc.createDocumentFragment();
        for (let w = 0; w < WEEKS; w++) frag.appendChild(doc.createElement("span"));
        bkTrackEl.replaceChildren(frag);
      }
      for (let w = 0; w < WEEKS; w++) {
        const dot = bkTrackEl.children[w];
        const monSlot = slots[w * 7];
        const rec = bkHistory[monSlot.key];
        if (rec && (rec.status === "ok" || rec.status === "failed")) {
          const isOk = rec.status === "ok";
          const cls = `sao-hm-bk-dot ${isOk ? "is-ok" : "is-fail"}`;
          if (dot.className !== cls) dot.className = cls;
          const sz = rec.size_bytes ? ` · ${escapeHtml(formatBytes(rec.size_bytes))}` : "";
          const atText = escapeHtml(rec.at ? formatCstTimestamp(rec.at) : monSlot.key);
          dot.tabIndex = 0;
          dot.setAttribute("role", "button");
          dot.setAttribute("aria-label", `${monSlot.key} 云备份${isOk ? "成功" : "失败"}`);
          dot.dataset.tip = `<div>${escapeHtml(monSlot.key)} 周一 · Google Drive 备份</div><div><span class="${isOk ? "is-bk-ok" : "is-bk-fail"}">${isOk ? "同步成功" : "同步失败"}${sz}</span></div><div>执行时间：${atText}</div>`;
        } else {
          if (dot.className !== "sao-hm-bk-dot") dot.className = "sao-hm-bk-dot";
          dot.removeAttribute("tabindex");
          dot.removeAttribute("role");
          dot.removeAttribute("aria-label");
          if (dot.dataset.tip) delete dot.dataset.tip;
        }
      }
    }

    const gridEl = card.querySelector(".sao-hm-grid");
    if (gridEl.children.length !== DAYS) {
      const frag = doc.createDocumentFragment();
      for (let i = 0; i < DAYS; i++) frag.appendChild(doc.createElement("div"));
      gridEl.replaceChildren(frag);
    }

    const currentWeekIdx = todaySlot ? todaySlot.weekIndex : WEEKS - 1;
    for (let idx = 0; idx < DAYS; idx++) {
      const s = slots[idx];
      const cell = gridEl.children[idx];
      const lv = s.isFuture ? 0 : getLv(activeValues[idx]);
      const isHighlight = currentMode === "weekly" ? s.weekIndex === currentWeekIdx && !s.isFuture : s.isToday;
      const cls = `sao-hm-cell${s.isFuture ? " is-future" : ""}${isHighlight ? " is-today" : ""}`;
      if (cell.className !== cls) cell.className = cls;
      if (lv > 0) {
        if (cell.dataset.lv !== String(lv)) cell.dataset.lv = String(lv);
      } else if (cell.dataset.lv) {
        delete cell.dataset.lv;
      }

      if (!s.isFuture) {
        const monKey = slots[s.weekIndex * 7].key;
        const bkRec = s.dow === 1 ? bkHistory[monKey] : null;
        const bkLine =
          bkRec && (bkRec.status === "ok" || bkRec.status === "failed")
            ? `<div><span class="${bkRec.status === "ok" ? "is-bk-ok" : "is-bk-fail"}">☁️ GDrive 备份${bkRec.status === "ok" ? "成功" : "失败"}${bkRec.size_bytes ? ` · ${escapeHtml(formatBytes(bkRec.size_bytes))}` : ""}</span></div>`
            : "";

        if (currentMode === "weekly") {
          const w = weeklyTotals[s.weekIndex];
          const sumSplit = w.up + w.down;
          const detail = sumSplit > 0 && sumSplit >= w.total * 0.85 ? ` (↑${formatBytes(w.up)} / ↓${formatBytes(w.down)})` : "";
          cell.dataset.tip = `<div>${escapeHtml(w.start)} ~ ${escapeHtml(w.end)} · 第 ${s.weekIndex + 1} 周</div><div>周总流量 <b>${escapeHtml(formatBytes(w.total))}</b>${escapeHtml(detail)}</div>${bkLine}`;
        } else if (currentMode === "cumulative") {
          cell.dataset.tip = `<div>截至 ${escapeHtml(s.key)} · ${WEEKDAYS_ZH[s.dow]}</div><div>累计消耗 <b>${escapeHtml(formatBytes(cumulativeTotals[idx]))}</b> · 当日 ${escapeHtml(formatBytes(s.total))}</div>${bkLine}`;
        } else {
          const sumSplit = s.up + s.down;
          const detail = sumSplit > 0 && sumSplit >= s.total * 0.85 ? ` (↑${formatBytes(s.up)} / ↓${formatBytes(s.down)})` : "";
          cell.dataset.tip = `<div>${escapeHtml(s.key)} · ${WEEKDAYS_ZH[s.dow]}${s.isToday ? "（今天）" : ""}</div><div>消耗流量 <b>${escapeHtml(formatBytes(s.total))}</b>${escapeHtml(detail)}</div>${bkLine}`;
        }
      } else if (cell.dataset.tip) {
        delete cell.dataset.tip;
      }
    }

    const monthsEl = card.querySelector(".sao-hm-months");
    const labels = buildMonthLabels(slots);
    const sig = labels.join("|");
    if (monthsEl.dataset.sig !== sig) {
      monthsEl.dataset.sig = sig;
      monthsEl.innerHTML = labels.map((m) => `<span>${escapeHtml(m)}</span>`).join("");
    }

    const bodyEl = card.querySelector(".sao-hm-body");
    const scroller = card.querySelector(".sao-hm-scroll");
    if (scroller && bodyEl) {
      const syncScrollState = () => {
        const maxScroll = scroller.scrollWidth - scroller.clientWidth;
        if (maxScroll > 2 && !scroller.dataset.userScrolled) {
          scroller.scrollLeft = maxScroll;
        }
        const curMax = scroller.scrollWidth - scroller.clientWidth;
        bodyEl.classList.toggle("can-scroll-left", curMax > 2 && scroller.scrollLeft > 4);
        bodyEl.classList.toggle("can-scroll-right", curMax > 2 && scroller.scrollLeft < curMax - 4);
      };
      win.requestAnimationFrame(syncScrollState);
    }
  }

  function createHeatmapCard() {
    const card = doc.createElement("section");
    card.className = "sao-hm-card";
    card.setAttribute("aria-label", "流量消耗热力图");
    card.innerHTML = `
      <div class="sao-hm-head">
        <div class="sao-hm-title-wrap">
          <div class="sao-hm-icon" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
          </div>
          <div>
            <div class="sao-hm-title">消耗流量热力图</div>
            <div class="sao-hm-sub">正在同步流量数据...</div>
          </div>
        </div>
        <div class="sao-hm-tabs" role="tablist" aria-label="统计维度">
          <button type="button" role="tab" aria-selected="true" class="sao-hm-tab is-active" data-mode="daily">每天</button>
          <button type="button" role="tab" aria-selected="false" class="sao-hm-tab" data-mode="weekly">每周</button>
          <button type="button" role="tab" aria-selected="false" class="sao-hm-tab" data-mode="cumulative">累计总量</button>
        </div>
      </div>
      <div class="sao-hm-body"><div class="sao-hm-scroll"><div class="sao-hm-bk-track"></div><div class="sao-hm-grid"></div><div class="sao-hm-months"></div></div></div>
      <div class="sao-hm-foot">
        <div class="sao-hm-summary">正在汇总...</div>
        <div class="sao-hm-legend"><span class="sao-hm-bk-legend"><b></b>云备份</span><span class="sao-hm-legend-sep" aria-hidden="true"></span><span>少</span><i></i><i data-lv="1"></i><i data-lv="2"></i><i data-lv="3"></i><i data-lv="4"></i><span>多</span></div>
      </div>`;

    const tabList = card.querySelector(".sao-hm-tabs");
    const tabs = [...card.querySelectorAll(".sao-hm-tab")];
    tabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        currentMode = btn.dataset.mode || "daily";
        hideTooltip();
        render();
      });
    });
    tabList?.addEventListener("keydown", (e) => {
      const idx = tabs.indexOf(doc.activeElement);
      if (idx < 0) return;
      let nextIdx = -1;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        tabs[nextIdx].focus();
        tabs[nextIdx].click();
      }
    });

    const bodyEl = card.querySelector(".sao-hm-body");
    const scroller = card.querySelector(".sao-hm-scroll");
    const updateMasks = () => {
      const maxScroll = scroller.scrollWidth - scroller.clientWidth;
      bodyEl.classList.toggle("can-scroll-left", maxScroll > 2 && scroller.scrollLeft > 4);
      bodyEl.classList.toggle("can-scroll-right", maxScroll > 2 && scroller.scrollLeft < maxScroll - 4);
    };
    const markUserScrolled = () => { scroller.dataset.userScrolled = "1"; };
    scroller.addEventListener("pointerdown", markUserScrolled, { passive: true });
    scroller.addEventListener("touchstart", markUserScrolled, { passive: true });
    scroller.addEventListener("wheel", markUserScrolled, { passive: true });
    scroller.addEventListener("scroll", updateMasks, { passive: true });
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (typeof win.ResizeObserver === "function") {
      resizeObserver = new win.ResizeObserver(() => {
        const maxScroll = scroller.scrollWidth - scroller.clientWidth;
        if (maxScroll > 2 && !scroller.dataset.userScrolled) {
          scroller.scrollLeft = maxScroll;
        }
        updateMasks();
      });
      resizeObserver.observe(scroller);
    }

    scroller.addEventListener("mouseover", (e) => {
      const target = e.target.closest(".sao-hm-cell, .sao-hm-bk-dot");
      if (target?.dataset.tip) showTooltip(target, target.dataset.tip);
    });
    scroller.addEventListener("mouseout", (e) => {
      if (e.target.closest(".sao-hm-cell, .sao-hm-bk-dot")) hideTooltip();
    });
    scroller.addEventListener("focusin", (e) => {
      const target = e.target.closest(".sao-hm-cell, .sao-hm-bk-dot");
      if (target?.dataset.tip) showTooltip(target, target.dataset.tip);
    });
    scroller.addEventListener("focusout", (e) => {
      if (e.target.closest(".sao-hm-cell, .sao-hm-bk-dot")) hideTooltip();
    });
    scroller.addEventListener("click", (e) => {
      const target = e.target.closest(".sao-hm-cell, .sao-hm-bk-dot");
      if (target?.dataset.tip) {
        e.stopPropagation();
        showTooltip(target, target.dataset.tip);
      }
    });
    return card;
  }

  let globalListenersBound = false;
  function mountIfNeeded() {
    if (doc.hidden) return;
    if (!globalListenersBound) {
      globalListenersBound = true;
      doc.addEventListener("click", hideTooltip);
      doc.addEventListener("keydown", (e) => {
        if (e.key === "Escape") hideTooltip();
      });
      doc.addEventListener("visibilitychange", () => {
        if (doc.hidden) hideTooltip();
      });
      win.addEventListener("scroll", hideTooltip, true);
    }
    const heroMain = doc.querySelector(".mao-dashboard-hero .mao-hero-main");
    if (!heroMain) {
      hideTooltip();
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      return;
    }
    if (!heroMain.querySelector(".sao-hm-card")) {
      heroMain.appendChild(createHeatmapCard());
      render();
    } else {
      const now = Date.now();
      if (now - lastDomSyncTs >= 10000) {
        lastDomSyncTs = now;
        if (syncDomTodayOnly()) render();
      }
    }
  }

  return { render, mountIfNeeded, applyRemoteState };
}
