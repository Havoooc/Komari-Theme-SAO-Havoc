/** DOM decorators for health tiles, net console, mobile bill pills, price flags, and route chips. */

import { formatBytes, formatTileSpec, parseBytesText } from "./sao-format.js";
import {
  CARRIERS,
  detectCarrierByText,
  detectCurrencyFlag,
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

function extractNodeId(card) {
  const link = card.querySelector('a[href*="/instance/"]');
  const hrefId = link?.getAttribute("href")?.split("/instance/")[1]?.split(/[?#]/)[0];
  if (hrefId) return decodeURIComponent(hrefId);
  if (card.id && card.id.startsWith("node-card-")) return card.id.slice("node-card-".length);
  return "";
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
  chip.querySelector(".sao-rt-chip-val").textContent = value;
  chip.dataset.sig = sig;
}

function upsertDot(head, carrier) {
  let dot = head.querySelector(".sao-rt-carrier-dot");
  const desiredClass = `sao-rt-carrier-dot is-${carrier}`;
  if (!dot) {
    dot = document.createElement("i");
    dot.className = desiredClass;
    dot.setAttribute("aria-hidden", "true");
  } else if (dot.className !== desiredClass) {
    dot.className = desiredClass;
  }
  const nameEl = head.querySelector(".multi-ping-name");
  if (nameEl) {
    if (dot.nextElementSibling !== nameEl) nameEl.before(dot);
  } else if (!dot.parentElement) {
    head.prepend(dot);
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
      const dispVal = rawVal || (metricKey === "load" ? "0.00" : "0");
      const specVal = formatTileSpec(metricKey, rawDetail, numVal, cpuCores);
      const sig = `${metricKey}|${labelText}|${dispVal}|${rawUnit}|${fillPct}|${specVal}`;

      if (item.dataset.saoMetric !== metricKey) item.dataset.saoMetric = metricKey;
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
      cell.querySelector(".sao-tile-foot").title = rawDetail || (metricKey === "load" ? `Load 1m: ${dispVal} (${cpuCores} 核)` : "");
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
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>' +
      '</span><div class="sao-net-data"><span class="sao-net-rate tabular"><span class="sao-net-up-v"></span><span class="sao-net-unit sao-net-up-u"></span></span>' +
      '<span class="sao-net-sub"><span class="sao-net-dir-long">上行 · </span>出站 <strong class="sao-net-out-t tabular"></strong></span></div></div>' +
      '<div class="sao-net-console-div" aria-hidden="true"></div>' +
      '<div class="sao-net-wing is-down"><span class="sao-net-badge" aria-hidden="true">' +
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>' +
      '</span><div class="sao-net-data"><span class="sao-net-rate tabular"><span class="sao-net-dn-v"></span><span class="sao-net-unit sao-net-dn-u"></span></span>' +
      '<span class="sao-net-sub"><span class="sao-net-dir-long">下行 · </span>入站 <strong class="sao-net-in-t tabular"></strong></span></div></div>';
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
    con.querySelector(".sao-net-out-t").textContent = outT;
    con.querySelector(".sao-net-in-t").textContent = inT;
  }
}

function decorateOfflineCards(root) {
  for (const card of root.querySelectorAll(".server-card, .compact-node-card")) {
    const isOffline = card.classList.contains("is-offline");
    const existing = card.querySelector(".sao-offline-badge");
    if (!isOffline) {
      if (existing) existing.remove();
      continue;
    }
    const targetRow = card.classList.contains("server-card")
      ? card.querySelector(".server-card-subtitle-row") || card.querySelector(".server-card-title-row")
      : card.querySelector(".compact-node-chip-row") || card.querySelector(".compact-node-title-row");
    if (!targetRow) continue;
    const badge = existing || document.createElement("span");
    if (!existing) {
      badge.className = "sao-offline-badge";
      badge.innerHTML = '<i aria-hidden="true"></i><span>离线</span>';
    }
    if (card.classList.contains("compact-node-card")) {
      const bill = targetRow.querySelector(":scope > .sao-mob-head-bill");
      if (bill) {
        if (badge.nextElementSibling !== bill) targetRow.insertBefore(badge, bill);
      } else if (badge.parentElement !== targetRow) {
        targetRow.appendChild(badge);
      }
    } else if (badge.parentElement !== targetRow) {
      targetRow.appendChild(badge);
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
    const trafficLabel = card.querySelector(".compact-node-traffic-label");
    const trafficVal = card.querySelector(".compact-node-traffic-value");
    if (trafficLabel && trafficVal) {
      const valText = (trafficVal.textContent || "").trim();
      const parts = valText.includes("/") ? valText.split("/") : [];
      const usedB = parts.length >= 2 ? parseBytesText(parts[0]) : 0;
      const totalB = parts.length >= 2 ? parseBytesText(parts[1]) : 0;
      let remSpan = trafficLabel.querySelector(":scope > .sao-mob-remain");
      if (totalB > 0) {
        const remStr = `剩余 ${formatBytes(Math.max(0, totalB - usedB))}`;
        if (!remSpan) {
          remSpan = document.createElement("span");
          remSpan.className = "sao-mob-remain tabular";
          trafficLabel.appendChild(remSpan);
        }
        trafficLabel.classList.add("has-sao-remain");
        if (remSpan.dataset.sig !== remStr) {
          remSpan.dataset.sig = remStr;
          remSpan.textContent = remStr;
        }
      } else {
        trafficLabel.classList.remove("has-sao-remain");
        if (remSpan) remSpan.remove();
      }
    }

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
    const expVal = (bRows[0]?.querySelector(".compact-node-info-row-value")?.textContent || "").trim();
    const rawPriceVal = (bRows[1]?.querySelector(".compact-node-info-row-value")?.textContent || "").trim();
    const priceVal = rawPriceVal.replace(/^([€£¥￥]|(?:C|US|HK)\$|\$)(\d+\.\d)(?=\/|$)/, "$1$20");
    const flagCode = detectCurrencyFlag(priceVal);
    chipRow.classList.add("has-sao-head-bill");
    let billWrap = chipRow.querySelector(":scope > .sao-mob-head-bill");
    if (!billWrap) {
      billWrap = document.createElement("div");
      billWrap.className = "sao-mob-head-bill";
      chipRow.appendChild(billWrap);
    }
    const billSig = `${expVal}|${priceVal}|${flagCode}`;
    if (billWrap.dataset.sig === billSig) continue;
    billWrap.dataset.sig = billSig;
    billWrap.textContent = "";
    if (expVal && expVal !== "--" && expVal !== "-") {
      const expEl = document.createElement("span");
      expEl.className = "sao-mob-exp-pill tabular";
      expEl.textContent = expVal;
      billWrap.appendChild(expEl);
    }
    if (priceVal && priceVal !== "--" && priceVal !== "-") {
      const priceEl = document.createElement("span");
      priceEl.className = "sao-mob-price-pill tabular";
      if (priceVal !== "免费" && priceVal !== "Free") {
        const img = document.createElement("img");
        img.className = "sao-cur-flag";
        img.src = `/assets/flags/${flagCode}.svg`;
        img.alt = "";
        img.setAttribute("aria-hidden", "true");
        img.loading = "lazy";
        img.draggable = false;
        priceEl.appendChild(img);
      }
      const txt = document.createElement("span");
      txt.textContent = priceVal;
      priceEl.appendChild(txt);
      billWrap.appendChild(priceEl);
    }
  }
}

function decoratePriceChips(root) {
  for (const chip of root.querySelectorAll(".dstatus-tags-row:not(.dstatus-tags-measure) .dstatus-price-chip")) {
    const text = (chip.textContent || "").trim();
    let img = chip.querySelector(":scope > .sao-cur-flag");
    if (!text || text === "免费" || text === "Free" || text === "--" || text === "-") {
      if (img) img.remove();
      delete chip.dataset.saoFlag;
      chip.classList.remove("has-sao-flag");
      continue;
    }
    const code = detectCurrencyFlag(text);
    if (!img) {
      img = document.createElement("img");
      img.className = "sao-cur-flag";
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      img.loading = "lazy";
      img.draggable = false;
      chip.prepend(img);
    }
    if (chip.dataset.saoFlag !== code) {
      chip.dataset.saoFlag = code;
      img.src = `/assets/flags/${code}.svg`;
    }
    chip.classList.add("has-sao-flag");
  }
}

function decorateRegionAllPill(root) {
  const bar = root.querySelector(".home-region-bar");
  const capsule = bar?.querySelector(":scope > .home-region-capsule");
  if (!bar || !capsule) return;

  const chips = [...capsule.querySelectorAll(".home-region-set:first-child .home-region-chip")];
  let total = 0;
  for (const chip of chips) {
    const m = (chip.textContent || "").match(/(\d+)\s*$/);
    if (m) total += parseInt(m[1], 10);
  }
  if (total <= 0) {
    total = root.querySelectorAll(".server-card, .compact-node-card").length;
  }
  const hasActiveChip = chips.some(
    (c) => c.getAttribute("aria-pressed") === "true" || c.dataset.active === "true" || c.classList.contains("is-active")
  );
  const allActive = !hasActiveChip;

  let allBtn = bar.querySelector(":scope > .sao-region-all");
  if (!allBtn) {
    allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "sao-region-all";
    allBtn.innerHTML = '<span>全部</span><span class="sao-region-all-cnt tabular"></span>';
    allBtn.addEventListener("click", () => {
      const currentCapsule = allBtn.parentElement?.querySelector(":scope > .home-region-capsule");
      const activeChip = currentCapsule?.querySelector(
        '.home-region-set:first-child .home-region-chip[data-active="true"], .home-region-set:first-child .home-region-chip[aria-pressed="true"], .home-region-set:first-child .home-region-chip.is-active'
      );
      if (activeChip) activeChip.click();
    });
    bar.insertBefore(allBtn, capsule);
  }

  const sig = `${total}|${allActive}`;
  if (allBtn.dataset.sig === sig) return;
  allBtn.dataset.sig = sig;
  allBtn.dataset.active = allActive ? "true" : "false";
  allBtn.setAttribute("aria-pressed", allActive ? "true" : "false");
  allBtn.querySelector(".sao-region-all-cnt").textContent = String(total);
}

export function renderCardDecorators(routeData, root = document) {
  decorateHealthTiles(root);
  decorateTrafficAndCompact(root);
  decoratePriceChips(root);
  decorateOfflineCards(root);
  decorateRegionAllPill(root);
  for (const card of root.querySelectorAll(".server-card, .compact-node-card, .mini-node-card")) {
    const id = extractNodeId(card);
    if (!id) continue;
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
      if (lHead) {
        lHead.classList.add("has-sao-route");
        upsertDot(lHead, carrier);
        upsertChip(lHead, "forward", "↗", carrier, label, node.forward);
      }
      const rHead = lossRows[idx]?.querySelector(".multi-ping-metric-head");
      if (rHead) {
        rHead.classList.add("has-sao-route");
        upsertChip(rHead, "return", "↙", carrier, label, node.return);
      }
    });
  }
}
