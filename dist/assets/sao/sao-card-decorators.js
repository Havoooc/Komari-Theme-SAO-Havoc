/** DOM decorators for health tiles, net console, quota bars, offline cards, route chips, and mobile summaries. */

import {
  classifyExpiryDays,
  classifyPingLevel,
  classifyUsageLevel,
  escapeHtml,
  estimateMonthlyCny,
  formatCurrencyText,
  formatMetricPercent,
  formatTileSpec,
  parseBytesText,
} from "./sao-format.js";
import {
  CARRIERS,
  detectCarrierByText,
  detectHealthMetric,
  resolveCell,
} from "./sao-route-model.js";

const TILE_ICONS = {
  cpu: '<svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="5" y="5" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v3M9 2v3M15 19v3M9 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>',
  ram: '<svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 19v-3M10 19v-3M14 19v-3M18 19v-3M8 11V9M16 11V9M12 11V9M2 15h20"/><rect width="20" height="10" x="2" y="6" rx="2"/></svg>',
  disk: '<svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg>',
  load: '<svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>',
};

const TILE_CAPTIONS = { cpu: "核心规格", ram: "已用", disk: "空间", load: "Load 1m" };
const CARRIER_BADGE = { telecom: "电", unicom: "联", mobile: "移" };
const expandedMobileIds = new Set();
const snapshotOfflineIds = new Set();
const boundRoots = new WeakSet();

function extractNodeId(card) {
  const link = card.querySelector('a[href*="/instance/"]');
  const hrefId = link?.getAttribute("href")?.split("/instance/")[1]?.split(/[?#]/)[0];
  if (hrefId) return decodeURIComponent(hrefId);
  if (card.id && card.id.startsWith("node-card-")) return card.id.slice("node-card-".length);
  return card.querySelector(".server-card-title-link, .compact-node-title")?.textContent?.trim() || "";
}

function showFloatingRouteTip(doc, target, text) {
  if (!text || !doc.body) return;
  let tip = doc.querySelector(".sao-hm-tip");
  if (!tip) {
    tip = doc.createElement("div");
    tip.className = "sao-hm-tip";
    doc.body.appendChild(tip);
  }
  tip.innerHTML = `<div style="max-width:260px;white-space:normal;">${escapeHtml(text)}</div>`;
  tip.classList.add("is-show");
  const rect = target.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const winW = doc.defaultView?.innerWidth || 1280;
  let left = rect.left + rect.width / 2 - tipRect.width / 2;
  let top = rect.top - tipRect.height - 8;
  if (left < 8) left = 8;
  if (left + tipRect.width > winW - 8) left = winW - tipRect.width - 8;
  if (top < 8) top = rect.bottom + 8;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function ensureDelegatedListeners(root) {
  const doc = root.ownerDocument || root;
  if (boundRoots.has(doc)) return;
  boundRoots.add(doc);

  doc.addEventListener("click", (e) => {
    const snapBtn = e.target.closest(".sao-off-snap-btn");
    if (snapBtn) {
      e.stopPropagation();
      const card = snapBtn.closest(".server-card, .compact-node-card");
      if (!card) return;
      const id = extractNodeId(card);
      if (snapshotOfflineIds.has(id)) {
        snapshotOfflineIds.delete(id);
        card.dataset.saoShowSnap = "0";
        snapBtn.textContent = "查看快照 ▾";
      } else {
        snapshotOfflineIds.add(id);
        card.dataset.saoShowSnap = "1";
        snapBtn.textContent = "收起快照 ▴";
      }
      return;
    }

    const expandTrigger = e.target.closest(".sao-mob-expand-btn, .sao-mob-summary");
    if (expandTrigger && !e.target.closest("a")) {
      e.stopPropagation();
      const card = expandTrigger.closest(".compact-node-card");
      if (!card || card.classList.contains("is-offline")) return;
      const id = extractNodeId(card);
      if (expandedMobileIds.has(id)) {
        expandedMobileIds.delete(id);
        card.dataset.saoCollapsed = "1";
      } else {
        expandedMobileIds.add(id);
        card.dataset.saoCollapsed = "0";
      }
      const btn = card.querySelector(".sao-mob-expand-btn");
      if (btn) {
        const exp = card.dataset.saoCollapsed !== "1";
        btn.setAttribute("aria-expanded", exp ? "true" : "false");
        btn.textContent = exp ? "▴" : "▾";
      }
      return;
    }

    const rtChip = e.target.closest(".sao-rt-chip");
    if (rtChip) {
      e.stopPropagation();
      showFloatingRouteTip(doc, rtChip, rtChip.dataset.saoTip || rtChip.title || "");
      return;
    }

    const tip = doc.querySelector(".sao-hm-tip.is-show");
    if (tip && !e.target.closest(".sao-hm-cell, .sao-hm-bk-dot, .sao-rt-chip")) {
      tip.classList.remove("is-show");
    }
  });

  doc.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      const rtChip = e.target.closest?.(".sao-rt-chip");
      if (rtChip) {
        e.preventDefault();
        showFloatingRouteTip(doc, rtChip, rtChip.dataset.saoTip || rtChip.title || "");
      }
    }
  });
}

function upsertChip(head, dirKey, arrow, carrier, label, record) {
  const [value, tone, detail] = resolveCell(record, carrier);
  const region = record?.carrier_meta?.[carrier]?.region || "第三方探测点";
  const dirDesc = dirKey === "forward" ? `${region} → VPS` : `VPS → ${region}`;
  const title = `${label}${dirKey === "forward" ? "去程" : "回程"}（${dirDesc}）：${detail}`;
  const sig = `${carrier}|${dirKey}|${value}|${tone}|${title}`;

  let chip = head.querySelector(`.sao-rt-chip[data-dir="${dirKey}"]`);
  const isNew = !chip;
  if (isNew) {
    chip = document.createElement("span");
    chip.dataset.dir = dirKey;
    chip.setAttribute("tabindex", "0");
    chip.setAttribute("role", "button");
    const arrowEl = document.createElement("span");
    arrowEl.className = "sao-rt-chip-arrow";
    arrowEl.textContent = arrow;
    const valEl = document.createElement("span");
    valEl.className = "sao-rt-chip-val";
    chip.append(arrowEl, valEl);
  }

  if (dirKey === "forward") {
    const nameEl = head.querySelector(".multi-ping-name");
    if (nameEl) {
      if (nameEl.nextElementSibling !== chip) nameEl.after(chip);
    } else if (isNew) {
      head.prepend(chip);
    }
  } else if (head.firstElementChild !== chip) {
    head.prepend(chip);
  }

  if (chip.dataset.sig === sig) return;
  chip.className = `sao-rt-chip is-${tone}`;
  chip.title = title;
  chip.dataset.saoTip = title;
  chip.setAttribute("aria-label", title);
  chip.querySelector(".sao-rt-chip-val").textContent = value;
  chip.dataset.sig = sig;
}

function upsertCarrierTag(head, carrier) {
  const oldDot = head.querySelector(".sao-rt-carrier-dot");
  if (oldDot) oldDot.remove();
  let tag = head.querySelector(".sao-rt-carrier-tag");
  const label = CARRIER_BADGE[carrier] || "线";
  if (!tag) {
    tag = document.createElement("span");
    tag.className = "sao-rt-carrier-tag";
    tag.setAttribute("aria-hidden", "true");
    tag.textContent = label;
  } else if (tag.textContent !== label) {
    tag.textContent = label;
  }
  const nameEl = head.querySelector(".multi-ping-name");
  if (nameEl) {
    if (tag.nextElementSibling !== nameEl) nameEl.before(tag);
  } else if (!tag.parentElement) {
    head.prepend(tag);
  }
}

function createTileCell() {
  const cell = document.createElement("div");
  cell.className = "sao-tile-cell";
  cell.innerHTML =
    '<div class="sao-tile-head">' +
      '<span class="sao-tile-left"><span class="sao-tile-chip"></span><span class="sao-tile-name"></span></span>' +
      '<span class="sao-tile-val tabular"><span class="sao-tile-num"></span><span class="sao-tile-unit"></span></span>' +
    "</div>" +
    '<div class="sao-tile-track"><div class="sao-tile-fill"></div></div>' +
    '<div class="sao-tile-foot"><span class="sao-tile-sub-k"></span><span class="sao-tile-sub-v tabular"></span></div>';
  return cell;
}

function extractHealthItemInfo(item, idx) {
  if (item.classList.contains("compact-node-gauge")) {
    const labelText = (item.querySelector(".compact-node-gauge-label > span:last-child")?.textContent || "").trim();
    const metricKey = detectHealthMetric(labelText, idx);
    const strongText = (item.querySelector(".compact-node-gauge-head > strong")?.textContent || "").trim();
    const hasPct = strongText.endsWith("%");
    const rawVal = hasPct ? strongText.slice(0, -1).trim() : strongText;
    const rawUnit = hasPct ? "%" : "";
    const parts = (item.getAttribute("title") || "").split(" · ");
    return { labelText, metricKey, rawVal, rawUnit, rawDetail: parts.length > 1 ? parts.slice(1).join(" · ").trim() : "" };
  }
  const head = item.querySelector(":scope > div:first-child");
  const labelEl = head?.querySelector("span.font-medium") || head?.firstElementChild?.querySelector("span:last-child");
  const valWrap = head?.querySelector(".tabular");
  const detailEl = item.querySelector(":scope > .metric-detail");
  if (!labelEl || !valWrap) return null;
  const labelText = (labelEl.textContent || "").trim();
  const metricKey = detectHealthMetric(labelText, idx);
  const rawVal = (valWrap.querySelector("span:first-child")?.textContent || valWrap.textContent || "").trim();
  const rawUnit = (valWrap.children.length > 1 ? valWrap.children[1].textContent : "").trim();
  const rawDetail = (detailEl?.dataset.empty === "true" ? "" : detailEl?.textContent || "").replace(/\u00a0/g, "").trim();
  return { labelText, metricKey, rawVal, rawUnit, rawDetail };
}

function decorateHealthTiles(root) {
  for (const grid of root.querySelectorAll(".server-metric-grid, .compact-node-vitals")) {
    const items = grid.querySelectorAll(":scope > .metric-item, :scope > .compact-node-gauge");
    if (items.length === 0) continue;

    let cpuCores = 1;
    items.forEach((it, idx) => {
      const info = extractHealthItemInfo(it, idx);
      if (info?.metricKey === "cpu") {
        const cm = info.rawDetail.match(/(\d+)\s*(?:核|cores?|vcpu)/i);
        if (cm) cpuCores = Math.max(1, parseInt(cm[1], 10));
      }
    });

    items.forEach((item, idx) => {
      const info = extractHealthItemInfo(item, idx);
      if (!info) return;
      const { labelText, metricKey, rawVal, rawUnit, rawDetail } = info;
      const numVal = parseFloat(rawVal);
      const safeNum = Number.isFinite(numVal) ? numVal : 0;
      const pct = Math.max(0, Math.min(100, metricKey === "load" ? (safeNum / cpuCores) * 100 : safeNum));
      const fillPct = pct <= 0 ? 0 : +Math.min(100, Math.max(pct, 3.5)).toFixed(2);
      const dispVal = formatMetricPercent(rawVal, metricKey);
      const level = classifyUsageLevel(pct);
      const specVal = formatTileSpec(metricKey, rawDetail, safeNum, cpuCores);
      const sig = `${metricKey}|${labelText}|${dispVal}|${rawVal}|${rawUnit}|${fillPct}|${specVal}|${level}`;

      if (item.dataset.saoMetric !== metricKey) item.dataset.saoMetric = metricKey;
      if (item.dataset.saoLevel !== level) item.dataset.saoLevel = level;
      item.classList.add("has-sao-tile");
      let cell = item.querySelector(":scope > .sao-tile-cell");
      if (!cell) {
        cell = createTileCell();
        item.appendChild(cell);
      }
      if (cell.dataset.sig === sig) return;
      cell.dataset.sig = sig;

      const chip = cell.querySelector(".sao-tile-chip");
      if (chip.dataset.iconKey !== metricKey) {
        chip.dataset.iconKey = metricKey;
        chip.innerHTML = TILE_ICONS[metricKey] || TILE_ICONS.cpu;
      }
      cell.querySelector(".sao-tile-name").textContent = labelText;
      cell.querySelector(".sao-tile-num").textContent = dispVal;
      const unitNode = cell.querySelector(".sao-tile-unit");
      unitNode.textContent = rawUnit;
      unitNode.style.display = rawUnit ? "" : "none";
      cell.querySelector(".sao-tile-fill").style.width = `${fillPct}%`;
      cell.querySelector(".sao-tile-sub-k").textContent = TILE_CAPTIONS[metricKey] || "";
      cell.querySelector(".sao-tile-sub-v").textContent = specVal;
      const detailTip = rawDetail || (metricKey === "load" ? `Load 1m: ${rawVal} (${cpuCores} 核)` : "");
      cell.title = `${labelText} ${rawVal}${rawUnit}${detailTip ? " · " + detailTip : ""}`;
      cell.querySelector(".sao-tile-foot").title = detailTip;
    });
  }
}

function readRowValUnit(row) {
  const strong = row?.querySelector(".compact-node-info-row-value");
  if (!strong) return { val: "0", unit: "" };
  const unit = (strong.querySelector("small")?.textContent || "").trim();
  const raw = (strong.textContent || "").trim();
  const val = unit && raw.endsWith(unit) ? raw.slice(0, raw.length - unit.length).trim() : raw;
  return { val: val || "0", unit };
}

function readDesktopTrafficStat(stat) {
  if (!stat) return { val: "0", unit: "", total: "--" };
  const valNode = stat.querySelector(".traffic-stat-value");
  const unit = (valNode?.querySelector(".traffic-stat-unit")?.textContent || "").trim();
  const raw = (valNode?.textContent || "").trim();
  const val = unit && raw.endsWith(unit) ? raw.slice(0, raw.length - unit.length).trim() : raw;
  const total = (stat.querySelector(".traffic-stat-foot > .tabular")?.textContent || "--").trim();
  return { val: val || "0", unit, total };
}

function syncNetConsole(container, up, dn, outT, inT, isOffline = false) {
  let con = container.querySelector(":scope > .sao-net-console");
  if (!con) {
    con = document.createElement("div");
    con.className = "sao-net-console";
    con.innerHTML =
      '<div class="sao-net-wing is-up"><span class="sao-net-badge" aria-hidden="true">' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>' +
      '</span><div class="sao-net-data"><span class="sao-net-sub">实时上行</span><span class="sao-net-rate tabular"><span class="sao-net-up-v"></span><span class="sao-net-unit sao-net-up-u"></span></span></div></div>' +
      '<div class="sao-net-console-div" aria-hidden="true"></div>' +
      '<div class="sao-net-wing is-down"><span class="sao-net-badge" aria-hidden="true">' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>' +
      '</span><div class="sao-net-data"><span class="sao-net-sub">实时下行</span><span class="sao-net-rate tabular"><span class="sao-net-dn-v"></span><span class="sao-net-unit sao-net-dn-u"></span></span></div></div>';
    container.appendChild(con);
  }
  con.classList.toggle("is-offline-snap", isOffline);
  const upV = isOffline ? "--" : up.val;
  const upU = isOffline ? "" : up.unit;
  const dnV = isOffline ? "--" : dn.val;
  const dnU = isOffline ? "" : dn.unit;
  const sig = `${isOffline}|${upV}|${upU}|${dnV}|${dnU}|${outT}|${inT}`;
  if (con.dataset.sig !== sig) {
    con.dataset.sig = sig;
    con.querySelector(".sao-net-up-v").textContent = upV;
    con.querySelector(".sao-net-up-u").textContent = upU;
    con.querySelector(".sao-net-dn-v").textContent = dnV;
    con.querySelector(".sao-net-dn-u").textContent = dnU;
    con.title = `累计出站 ${outT} · 入站 ${inT}`;
  }
}

function decorateTrafficQuota(root) {
  for (const q of root.querySelectorAll(".traffic-quota")) {
    const usageText = (q.querySelector(".traffic-quota-usage")?.textContent || "").trim();
    const remainText = (q.querySelector(".traffic-quota-remain")?.textContent || "").trim();
    if (!usageText.includes("/")) continue;
    const [usedStr, totalStr] = usageText.split("/");
    const usedB = parseBytesText(usedStr);
    const totalB = parseBytesText(totalStr);
    const pct = totalB > 0 ? Math.min(100, Math.round((usedB / totalB) * 100)) : 0;
    const level = classifyUsageLevel(pct);
    q.classList.add("has-sao-quota");
    q.dataset.saoQuotaLevel = level;
    q.title = remainText ? `已用 ${usageText}（${pct}%）· 剩余 ${remainText}` : `已用 ${usageText}（${pct}%）`;

    let head = q.querySelector(":scope > .sao-quota-head");
    if (!head) {
      head = document.createElement("div");
      head.className = "sao-quota-head";
      head.innerHTML = '<span class="sao-quota-k">已用流量</span><strong class="sao-quota-v tabular"></strong>';
      q.prepend(head);
    }
    let track = q.querySelector(":scope > .sao-quota-track");
    if (!track) {
      track = document.createElement("div");
      track.className = "sao-quota-track";
      track.innerHTML = '<div class="sao-quota-fill"></div>';
      q.appendChild(track);
    }
    const valStr = `${usageText} · ${pct}%`;
    if (head.dataset.sig !== valStr) {
      head.dataset.sig = valStr;
      head.querySelector(".sao-quota-v").textContent = valStr;
      track.querySelector(".sao-quota-fill").style.width = `${pct}%`;
    }
  }

  for (const t of root.querySelectorAll(".compact-node-traffic")) {
    const body = t.querySelector(".compact-node-traffic-body");
    const valText = (t.querySelector(".compact-node-traffic-value")?.textContent || "").trim();
    if (!body || !valText.includes("/")) continue;
    const [usedStr, totalStr] = valText.split("/");
    const usedB = parseBytesText(usedStr);
    const totalB = parseBytesText(totalStr);
    const pct = totalB > 0 ? Math.min(100, Math.round((usedB / totalB) * 100)) : 0;
    const level = classifyUsageLevel(pct);
    t.classList.add("has-sao-quota");
    t.dataset.saoQuotaLevel = level;

    const labelEl = body.querySelector(".compact-node-traffic-label");
    if (labelEl && !labelEl.querySelector(".sao-meta-override")) {
      const ov = document.createElement("span");
      ov.className = "sao-meta-override";
      ov.textContent = "已用流量";
      labelEl.classList.add("has-sao-override");
      labelEl.appendChild(ov);
    }

    const upEl = body.querySelector(".compact-node-traffic-uptime");
    if (upEl) {
      const m = (upEl.textContent || "").match(/(\d+)/);
      if (m) {
        const nextTxt = `运行 ${m[1]} 天`;
        let ov = upEl.querySelector(".sao-meta-override");
        if (!ov) {
          ov = document.createElement("span");
          ov.className = "sao-meta-override";
          upEl.classList.add("has-sao-override");
          upEl.appendChild(ov);
        }
        if (ov.textContent !== nextTxt) ov.textContent = nextTxt;
      }
    }

    let pctSpan = body.querySelector(".sao-mob-quota-pct");
    if (!pctSpan) {
      pctSpan = document.createElement("span");
      pctSpan.className = "sao-mob-quota-pct tabular";
      const valEl = body.querySelector(".compact-node-traffic-value");
      if (valEl) valEl.after(pctSpan);
    }
    const pctText = ` · ${pct}%`;
    if (pctSpan.textContent !== pctText) pctSpan.textContent = pctText;

    let track = body.querySelector(":scope > .sao-quota-track");
    if (!track) {
      track = document.createElement("div");
      track.className = "sao-quota-track";
      track.innerHTML = '<div class="sao-quota-fill"></div>';
      body.appendChild(track);
    }
    track.querySelector(".sao-quota-fill").style.width = `${pct}%`;
  }
}

function decorateOfflineCards(root) {
  for (const card of root.querySelectorAll(".server-card, .compact-node-card")) {
    const isOffline = card.classList.contains("is-offline");
    const id = extractNodeId(card);
    const existingBadge = card.querySelector(".sao-offline-badge");
    const existingBanner = card.querySelector(".sao-offline-banner");
    if (!isOffline) {
      if (existingBadge) existingBadge.remove();
      if (existingBanner) existingBanner.remove();
      delete card.dataset.saoShowSnap;
      continue;
    }

    const isDesktop = card.classList.contains("server-card");
    const targetRow = isDesktop
      ? card.querySelector(".server-card-title-row")
      : card.querySelector(".compact-node-title-row");
    if (targetRow && !existingBadge) {
      const badge = document.createElement("span");
      badge.className = "sao-offline-badge";
      badge.innerHTML = '<i aria-hidden="true"></i><span>离线</span>';
      targetRow.appendChild(badge);
    }

    const header = isDesktop ? card.querySelector(".server-card-header") : card.querySelector(".compact-node-header");
    const showSnap = snapshotOfflineIds.has(id);
    card.dataset.saoShowSnap = showSnap ? "1" : "0";
    if (header && !existingBanner) {
      const banner = document.createElement("div");
      banner.className = "sao-offline-banner";
      banner.innerHTML =
        `<span class="sao-off-msg"><i aria-hidden="true"></i>节点已离线 · 暂停展示旧数据</span>` +
        `<button type="button" class="sao-off-snap-btn">${showSnap ? "收起快照 ▴" : "查看快照 ▾"}</button>`;
      header.after(banner);
    } else if (existingBanner) {
      const btn = existingBanner.querySelector(".sao-off-snap-btn");
      const wantTxt = showSnap ? "收起快照 ▴" : "查看快照 ▾";
      if (btn && btn.textContent !== wantTxt) btn.textContent = wantTxt;
    }
  }
}

function decorateTrafficAndCompact(root) {
  for (const sec of root.querySelectorAll(".server-traffic-section")) {
    const stats = sec.querySelectorAll(":scope > .traffic-stat");
    if (stats.length < 2) continue;
    const up = readDesktopTrafficStat(stats[0]);
    const dn = readDesktopTrafficStat(stats[1]);
    const isOffline = Boolean(sec.closest(".server-card")?.classList.contains("is-offline"));
    sec.classList.add("has-sao-net-console");
    syncNetConsole(sec, up, dn, up.total, dn.total, isOffline);
  }

  for (const card of root.querySelectorAll(".compact-node-card")) {
    const strip = card.querySelector(".compact-node-info-strip");
    if (!strip) continue;
    const isOffline = card.classList.contains("is-offline");
    const rateTile = strip.querySelector('[aria-label="实时速率"]');
    if (rateTile) {
      const rateRows = rateTile.querySelectorAll(".compact-node-info-row");
      const up = readRowValUnit(rateRows[0]);
      const dn = readRowValUnit(rateRows[1]);
      const totRows = strip.querySelector('[aria-label="累计流量"]')?.querySelectorAll(".compact-node-info-row") || [];
      const outT = totRows[0] ? (totRows[0].querySelector(".compact-node-info-row-value")?.textContent || "--").trim() : "--";
      const inT = totRows[1] ? (totRows[1].querySelector(".compact-node-info-row-value")?.textContent || "--").trim() : "--";
      strip.classList.add("has-sao-mob-net");
      syncNetConsole(strip, up, dn, outT, inT, isOffline);
    }

    const chipRow = card.querySelector(".compact-node-chip-row");
    const billTile = strip.querySelector('[aria-label="费用到期"]');
    if (!chipRow || !billTile) continue;
    const bRows = billTile.querySelectorAll(".compact-node-info-row");
    const rawExp = (bRows[0]?.querySelector(".compact-node-info-row-value")?.textContent || "").trim();
    const rawPrice = (bRows[1]?.querySelector(".compact-node-info-row-value")?.textContent || "").trim();
    const expDaysMatch = rawExp.match(/(\d+)/);
    const expDays = expDaysMatch ? parseInt(expDaysMatch[1], 10) : NaN;
    const expLabel = Number.isFinite(expDays) ? `余 ${expDays} 天` : rawExp;
    const expLevel = classifyExpiryDays(expDays);
    const priceLabel = formatCurrencyText(rawPrice);
    const normLabel = estimateMonthlyCny(rawPrice);

    chipRow.classList.add("has-sao-head-bill");
    let billWrap = chipRow.querySelector(":scope > .sao-mob-head-bill");
    if (!billWrap) {
      billWrap = document.createElement("div");
      billWrap.className = "sao-mob-head-bill";
      chipRow.appendChild(billWrap);
    }
    const billSig = `${expLabel}|${expLevel}|${priceLabel}|${normLabel}`;
    if (billWrap.dataset.sig === billSig) continue;
    billWrap.dataset.sig = billSig;
    billWrap.textContent = "";
    if (expLabel && expLabel !== "--" && expLabel !== "-") {
      const expEl = document.createElement("span");
      expEl.className = "sao-mob-exp-pill tabular";
      expEl.dataset.saoExpLevel = expLevel;
      expEl.textContent = expLabel;
      billWrap.appendChild(expEl);
    }
    if (priceLabel && priceLabel !== "--" && priceLabel !== "-") {
      const priceEl = document.createElement("span");
      priceEl.className = "sao-mob-price-pill tabular";
      priceEl.title = normLabel ? `${priceLabel}（${normLabel}）` : priceLabel;
      priceEl.textContent = priceLabel;
      billWrap.appendChild(priceEl);
    }
  }
}

function decorateFooterAndPrice(root) {
  for (const meta of root.querySelectorAll(".server-card-footer .server-card-meta")) {
    const labelEl = meta.querySelector(".server-card-meta-label");
    const origSpan = labelEl?.querySelector("span:not(.sao-meta-override)");
    if (!labelEl || !origSpan) continue;
    const rawLabel = (origSpan.textContent || "").trim();
    if (rawLabel === "在线") {
      meta.dataset.saoMetaKind = "uptime";
      labelEl.classList.add("has-sao-override");
      let ov = labelEl.querySelector(".sao-meta-override");
      if (!ov) {
        ov = document.createElement("span");
        ov.className = "sao-meta-override";
        ov.textContent = "运行";
        labelEl.appendChild(ov);
      }
    } else if (rawLabel === "到期") {
      meta.dataset.saoMetaKind = "expiry";
      const valText = meta.querySelector(".server-card-meta-value")?.textContent || "";
      const dm = valText.match(/(\d+)/);
      meta.dataset.saoExpLevel = classifyExpiryDays(dm ? parseInt(dm[1], 10) : NaN);
    }
  }

  for (const chip of root.querySelectorAll(".dstatus-tags-row:not(.dstatus-tags-measure) .dstatus-price-chip")) {
    const legacyFlag = chip.querySelector(".sao-cur-flag");
    if (legacyFlag) legacyFlag.remove();
    let raw = chip.dataset.saoRawPrice || "";
    if (!raw) {
      raw = [...chip.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join("")
        .trim();
      if (!raw) raw = (chip.getAttribute("title") || "").replace(/^续费价格\s*/, "").trim();
      chip.dataset.saoRawPrice = raw;
    }
    if (!raw) continue;
    const formatted = formatCurrencyText(raw);
    const norm = estimateMonthlyCny(raw);
    chip.classList.remove("has-sao-flag");
    chip.classList.add("has-sao-price");
    chip.title = norm ? `${formatted}（${norm}）` : formatted;
    let txtSpan = chip.querySelector(".sao-price-text");
    if (!txtSpan) {
      txtSpan = document.createElement("span");
      txtSpan.className = "sao-price-text";
      chip.appendChild(txtSpan);
    }
    if (txtSpan.textContent !== formatted) txtSpan.textContent = formatted;
    let normSpan = chip.querySelector(".sao-price-norm");
    if (norm) {
      if (!normSpan) {
        normSpan = document.createElement("span");
        normSpan.className = "sao-price-norm";
        chip.appendChild(normSpan);
      }
      if (normSpan.textContent !== norm) normSpan.textContent = norm;
    } else if (normSpan) {
      normSpan.remove();
    }
  }
}

function decoratePingAndRoutes(root, routeData) {
  for (const card of root.querySelectorAll(".server-card, .compact-node-card, .mini-node-card")) {
    const id = extractNodeId(card);
    if (!id) continue;
    const titleText = (card.querySelector(".server-card-title-link, .compact-node-title")?.textContent || "").trim();
    const isDomestic = /中国|杭州|国内|北京|上海|广州|深圳|\bCN\b/i.test(titleText);
    const pingSec = card.querySelector(".multi-ping-status");
    if (pingSec && !pingSec.querySelector(":scope > .sao-ping-head")) {
      const headEl = document.createElement("div");
      headEl.className = "sao-ping-head";
      headEl.setAttribute("aria-hidden", "true");
      headEl.innerHTML =
        '<div class="sao-ping-head-col"><span>线路 · 去程</span><span>延迟</span></div>' +
        '<div class="sao-ping-head-col"><span>回程</span><span>丢包</span></div>';
      pingSec.prepend(headEl);
    }

    const cols = card.querySelectorAll(".multi-ping-columns > .multi-ping-metric-column");
    if (cols.length < 2) continue;
    const node = routeData?.[id] || {};
    const latencyRows = cols[0].querySelectorAll(".multi-ping-metric-row");
    const lossRows = cols[1].querySelectorAll(".multi-ping-metric-row");

    latencyRows.forEach((row, idx) => {
      const text = row.querySelector(".multi-ping-name")?.textContent || row.getAttribute("title") || "";
      const matched = detectCarrierByText(text, idx);
      if (!matched) return;
      const [carrier, label] = matched;
      const lHead = row.querySelector(".multi-ping-metric-head");
      const rHead = lossRows[idx]?.querySelector(".multi-ping-metric-head");

      const latValNode = lHead?.querySelector("strong.multi-ping-value");
      const lossValNode = rHead?.querySelector("strong.multi-ping-value");
      const latNum = parseFloat((latValNode?.textContent || "").replace(/[^0-9.]/g, ""));
      const lossNum = parseFloat((lossValNode?.textContent || "").replace(/[^0-9.]/g, ""));
      const { latencyLevel, lossLevel } = classifyPingLevel(latNum, lossNum, isDomestic);
      if (latValNode && latValNode.dataset.saoPingLevel !== latencyLevel) latValNode.dataset.saoPingLevel = latencyLevel;
      if (lossValNode && lossValNode.dataset.saoPingLevel !== lossLevel) lossValNode.dataset.saoPingLevel = lossLevel;

      if (lHead) {
        lHead.classList.add("has-sao-route");
        const nameEl = lHead.querySelector(".multi-ping-name");
        if (nameEl && !nameEl.querySelector(".sao-meta-override")) {
          const ov = document.createElement("span");
          ov.className = "sao-meta-override";
          ov.textContent = label;
          nameEl.classList.add("has-sao-override");
          nameEl.appendChild(ov);
        }
        upsertCarrierTag(lHead, carrier);
        upsertChip(lHead, "forward", "↗", carrier, label, node.forward);
      }
      if (rHead) {
        rHead.classList.add("has-sao-route");
        upsertChip(rHead, "return", "↙", carrier, label, node.return);
      }
    });
  }
}

function decorateMobileSummaries(root) {
  for (const card of root.querySelectorAll(".compact-node-card")) {
    const id = extractNodeId(card);
    const isOffline = card.classList.contains("is-offline");
    const isExpanded = isOffline || expandedMobileIds.has(id);
    card.dataset.saoCollapsed = isExpanded ? "0" : "1";

    const actions = card.querySelector(".compact-node-actions");
    if (actions) {
      let btn = actions.querySelector(".sao-mob-expand-btn");
      if (isOffline) {
        if (btn) btn.remove();
      } else {
        if (!btn) {
          btn = document.createElement("button");
          btn.type = "button";
          btn.className = "sao-mob-expand-btn";
          btn.setAttribute("aria-label", "展开或收起节点详情");
          actions.prepend(btn);
        }
        btn.setAttribute("aria-expanded", isExpanded ? "true" : "false");
        const icon = isExpanded ? "▴" : "▾";
        if (btn.textContent !== icon) btn.textContent = icon;
      }
    }

    let summary = card.querySelector(":scope > .sao-mob-summary");
    if (isOffline) {
      if (summary) summary.remove();
      continue;
    }

    const header = card.querySelector(".compact-node-header");
    if (!header) continue;
    if (!summary) {
      summary = document.createElement("div");
      summary.className = "sao-mob-summary";
      header.after(summary);
    }

    const gauges = [...card.querySelectorAll(".compact-node-vitals > .compact-node-gauge")];
    const mData = gauges.slice(0, 3).map((g, i) => {
      const k = ["C", "M", "D"][i];
      const num = g.querySelector(".sao-tile-num")?.textContent || "--";
      const lv = g.dataset.saoLevel || "ok";
      return { k, num, lv };
    });

    const upV = card.querySelector(".sao-net-up-v")?.textContent || "0";
    const upU = card.querySelector(".sao-net-up-u")?.textContent || "";
    const dnV = card.querySelector(".sao-net-dn-v")?.textContent || "0";
    const dnU = card.querySelector(".sao-net-dn-u")?.textContent || "";
    const qPct = (card.querySelector(".sao-mob-quota-pct")?.textContent || "").replace(/^[\s·]+/, "").trim();
    const expText = card.querySelector(".sao-mob-exp-pill")?.textContent || "";
    const expLv = card.querySelector(".sao-mob-exp-pill")?.dataset.saoExpLevel || "ok";

    let worstPing = null;
    for (const row of card.querySelectorAll(".compact-node-bottom .multi-ping-metric-column:first-child .multi-ping-metric-row")) {
      const vNode = row.querySelector("strong.multi-ping-value");
      const ms = parseFloat((vNode?.textContent || "").replace(/[^0-9.]/g, ""));
      const lv = vNode?.dataset.saoPingLevel || "ok";
      const name = row.querySelector(".multi-ping-name")?.textContent || "";
      const shortCarrier = name.includes("电信") ? "电信" : name.includes("联通") ? "联通" : name.includes("移动") ? "移动" : name;
      if (Number.isFinite(ms) && (!worstPing || (lv !== "ok" && worstPing.lv === "ok") || ms > worstPing.ms)) {
        worstPing = { ms: Math.round(ms), lv, name: shortCarrier };
      }
    }

    const pingBadge = worstPing ? `${worstPing.name} ${worstPing.ms}ms` : "";
    const pingLv = worstPing ? worstPing.lv : "ok";
    const sig = `${mData.map((x) => `${x.k}${x.num}${x.lv}`).join("|")}|${upV}${upU}|${dnV}${dnU}|${qPct}|${expText}${expLv}|${pingBadge}${pingLv}`;
    if (summary.dataset.sig === sig) continue;
    summary.dataset.sig = sig;

    const metricSpans = mData
      .map((x) => `<span class="sao-ms-pill is-${x.lv} tabular">${x.k} ${escapeHtml(x.num)}%</span>`)
      .join("");
    const pingSpan = pingBadge ? `<span class="sao-ms-ping is-${pingLv} tabular">${escapeHtml(pingBadge)}</span>` : "";
    const expSpan = expText ? `<span class="sao-ms-exp is-${expLv} tabular">${escapeHtml(expText)}</span>` : "";

    summary.innerHTML =
      `<div class="sao-ms-row">` +
        `<div class="sao-ms-metrics">${metricSpans}${qPct ? `<span class="sao-ms-pill is-ok tabular">流量 ${escapeHtml(qPct)}</span>` : ""}</div>` +
        `<span class="sao-ms-chevron" aria-hidden="true">详情</span>` +
      `</div>` +
      `<div class="sao-ms-row">` +
        `<span class="sao-ms-net tabular"><em class="is-up">↑${escapeHtml(upV + upU)}</em><em class="is-dn">↓${escapeHtml(dnV + dnU)}</em></span>` +
        `<div class="sao-ms-meta">${pingSpan}${expSpan}</div>` +
      `</div>`;
  }
}

export function renderCardDecorators(routeData, root = document) {
  ensureDelegatedListeners(root);
  decorateHealthTiles(root);
  decorateTrafficAndCompact(root);
  decorateTrafficQuota(root);
  decorateFooterAndPrice(root);
  decorateOfflineCards(root);
  decoratePingAndRoutes(root, routeData);
  decorateMobileSummaries(root);
}