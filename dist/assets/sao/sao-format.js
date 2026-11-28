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
