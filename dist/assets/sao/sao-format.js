/** Pure formatting, escaping, and numeric unit utilities for SAO-Havoc custom UI. */

const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

export function toLocalDateKey(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatBytes(bytes) {
  const v = Number(bytes) || 0;
  if (v <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let idx = 0;
  let num = v;
  while (num >= 1024 && idx < units.length - 1) {
    num /= 1024;
    idx += 1;
  }
  if (idx === 0) return `${Math.round(num)} B`;
  const fixed = num >= 100 ? num.toFixed(0) : num >= 10 ? num.toFixed(1) : num.toFixed(2);
  return `${fixed} ${units[idx]}`;
}

export function parseBytesText(text) {
  if (!text) return 0;
  const m = String(text)
    .replace(/,/g, "")
    .match(/([\d.]+)\s*(B|KB|MB|GB|TB|PB|KiB|MiB|GiB|TiB)/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  if (!Number.isFinite(val)) return 0;
  const mult = {
    B: 1,
    KB: 1024,
    KIB: 1024,
    MB: 1024 ** 2,
    MIB: 1024 ** 2,
    GB: 1024 ** 3,
    GIB: 1024 ** 3,
    TB: 1024 ** 4,
    TIB: 1024 ** 4,
    PB: 1024 ** 5,
  }[m[2].toUpperCase()] || 1;
  return Math.round(val * mult);
}

export function shortUnit(unit) {
  const u = String(unit || "").toUpperCase();
  if (u === "TB") return "T";
  if (u === "GB") return "G";
  if (u === "MB") return "M";
  if (u === "KB") return "K";
  return u;
}

export function formatTileSpec(metricKey, detail, numVal, cpuCores) {
  if (metricKey === "load") {
    const ratio = numVal / Math.max(1, cpuCores);
    if (ratio < 0.7) return "空闲平稳";
    if (ratio <= 1.2) return "中等负载";
    return "高负载";
  }
  const d = String(detail || "").trim();
  if (!d) return "\u00A0";
  const m = d.match(/^([\d.]+)\s*(TB|GB|MB|KB|B)\s*\/\s*([\d.]+)\s*(TB|GB|MB|KB|B)$/i);
  if (m) {
    const [, v1, u1, v2, u2] = m;
    const up1 = u1.toUpperCase();
    const up2 = u2.toUpperCase();
    return up1 === up2 ? `${v1} / ${v2} ${up2}` : `${v1} ${shortUnit(u1)} / ${v2} ${shortUnit(u2)}`;
  }
  return d;
}

const CURRENCY_RATES_CNY = {
  CNY: 1,
  RMB: 1,
  USD: 7.25,
  CAD: 5.2,
  EUR: 7.8,
  GBP: 9.2,
  HKD: 0.93,
  JPY: 0.048,
};

/** Format raw renewal text using explicit currency codes instead of country flags. */
export function formatCurrencyText(rawPrice) {
  const s = String(rawPrice ?? "").trim();
  if (!s || s === "免费") return s;
  const rules = [
    [/^(?:CA\$|C\$|CAD)\s*/i, "CAD "],
    [/^(?:HK\$|HKD)\s*/i, "HKD "],
    [/^(?:US\$|USD|\$)\s*/i, "USD "],
    [/^(?:€|EUR)\s*/i, "EUR "],
    [/^(?:£|GBP)\s*/i, "GBP "],
    [/^(?:￥|¥|CNY|RMB)\s*/i, "¥"],
    [/^(?:JPY)\s*/i, "JPY "],
  ];
  for (const [pat, rep] of rules) {
    if (pat.test(s)) return s.replace(pat, rep);
  }
  return s;
}

/** Estimate monthly CNY cost from mixed-currency / multi-year billing labels. */
export function estimateMonthlyCny(rawPrice) {
  const s = String(rawPrice ?? "").trim();
  if (!s || s.includes("免费")) return "";
  let code = "";
  if (/^(?:CA\$|C\$|CAD)\b|^(?:CA\$|C\$)/i.test(s)) code = "CAD";
  else if (/^(?:HK\$|HKD)\b|^HK\$/i.test(s)) code = "HKD";
  else if (/^(?:€|EUR)/i.test(s)) code = "EUR";
  else if (/^(?:£|GBP)/i.test(s)) code = "GBP";
  else if (/^(?:¥|￥|CNY|RMB)/i.test(s)) code = "CNY";
  else if (/^JPY\b/i.test(s)) code = "JPY";
  else if (/^(?:US\$|USD|\$)/i.test(s)) code = "USD";
  if (!code) return "";

  const amtMatch = s.match(/(\d+(?:\.\d+)?)/);
  if (!amtMatch) return "";
  const amount = parseFloat(amtMatch[1]);
  if (!Number.isFinite(amount) || amount <= 0) return "";

  let months = 0;
  if (/五年|5\s*年/i.test(s)) months = 60;
  else if (/四年|4\s*年/i.test(s)) months = 48;
  else if (/三年|3\s*年/i.test(s)) months = 36;
  else if (/两年|2\s*年/i.test(s)) months = 24;
  else if (/半年|6\s*(?:个月|月)/i.test(s)) months = 6;
  else if (/年|yr|year/i.test(s)) months = 12;
  else if (/季|quarter/i.test(s)) months = 3;
  else if (/月|mo|month/i.test(s)) months = 1;
  if (!months) return "";

  const monthly = (amount * CURRENCY_RATES_CNY[code]) / months;
  if (!Number.isFinite(monthly) || monthly <= 0) return "";
  const rounded = monthly >= 100 ? String(Math.round(monthly)) : monthly.toFixed(1).replace(/\.0$/, "");
  return `≈ ¥${rounded}/月`;
}

/** Normalize metric precision across desktop and mobile: integer % or 2dp load. */
export function formatMetricPercent(rawVal, metricKey) {
  const num = parseFloat(String(rawVal ?? "").replace(/[^0-9.-]/g, ""));
  if (metricKey === "load") {
    return Number.isFinite(num) ? num.toFixed(2) : "0.00";
  }
  return Number.isFinite(num) ? String(Math.round(num)) : "0";
}

/** Classify capacity/quota percentage into semantic ok/warn/crit levels. */
export function classifyUsageLevel(pct) {
  const v = Number(pct);
  if (!Number.isFinite(v)) return "ok";
  if (v >= 85) return "crit";
  if (v >= 60) return "warn";
  return "ok";
}

/** Classify remaining validity days into ok/warn/crit alert buckets. */
export function classifyExpiryDays(days) {
  if (!Number.isFinite(days)) return "ok";
  if (days <= 7) return "crit";
  if (days <= 30) return "warn";
  return "ok";
}

/** Classify ping latency & packet loss using domestic vs overseas baselines. */
export function classifyPingLevel(latencyMs, lossPct, isDomestic = false) {
  const loss = Number(lossPct);
  const lossLevel = !Number.isFinite(loss) ? "ok" : loss > 5 ? "crit" : loss > 2 ? "warn" : "ok";
  const lat = Number(latencyMs);
  let latencyLevel = "ok";
  if (Number.isFinite(lat)) {
    if (isDomestic) {
      latencyLevel = lat > 120 ? "crit" : lat >= 60 ? "warn" : "ok";
    } else {
      latencyLevel = lat > 300 ? "crit" : lat >= 200 ? "warn" : "ok";
    }
  }
  return { latencyLevel, lossLevel };
}
