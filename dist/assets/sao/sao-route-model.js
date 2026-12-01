/** Pure route display classification, carrier detection, and currency/metric mapping. */

export const CARRIERS = [
  ["telecom", "电信"],
  ["unicom", "联通"],
  ["mobile", "移动"],
];

export const STALE_MS = 72 * 3600 * 1000;
export const TRANSIENT_FAIL_MS = 24 * 3600 * 1000;

export const SHORT_ROUTE_MAP = {
  "国内电信": "直连电信",
  "国内联通": "直连联通",
  "国内移动": "直连移动",
};

export function resolveRouteDisplay(value, meta, nowMs = Date.now()) {
  if (!value) {
    const attempted = Boolean(meta?.last_attempt_at);
    const status = attempted ? "最近探测未得到有效结果" : "尚未探测";
    const attemptTs = attempted ? Date.parse(meta.last_attempt_at) : NaN;
    const detail = attempted
      ? `${status}：${Number.isFinite(attemptTs) ? new Date(attemptTs).toLocaleString("zh-CN") : "未知"}`
      : status;
    return {
      displayVal: attempted ? "未识别" : "待检测",
      tone: "pending",
      isTight: false,
      toneClass: "pending",
      status,
      detail,
      partial: false,
    };
  }

  const time = meta?.probed_at;
  const isStatic = meta?.static === true;
  const parsedTs = time ? Date.parse(time) : NaN;
  const validTime = Number.isFinite(parsedTs);
  const ageMs = validTime ? nowMs - parsedTs : Infinity;
  const stale = !isStatic && (!validTime || ageMs > STALE_MS);
  const transientFail = !isStatic && meta?.status === "failed" && ageMs <= TRANSIENT_FAIL_MS;
  const status = isStatic
    ? "已登记"
    : stale
      ? "已过期"
      : transientFail
        ? "最近复测未成功（沿用 24h 内上次成功结果）"
        : meta?.status === "failed"
          ? "最近探测失败，沿用历史结果"
          : meta?.status === "held"
            ? "变化待确认"
            : "正常";

  const partial = meta?.destination_reached === false || meta?.path_incomplete === true;
  const quality =
    meta?.quality === "excellent" || meta?.quality === "good" || meta?.quality === "standard"
      ? meta.quality
      : /^(国内|CN2|9929|CMIN2)/i.test(value)
        ? "excellent"
        : /(10099|CMI)/i.test(value)
          ? "good"
          : "standard";
  const tone = isStatic ? quality : stale || (meta?.status !== "ok" && !transientFail) ? "pending" : quality;

  const viaNote = meta?.via ? `（${meta.via}）` : "";
  const partialNote = partial ? " · 末跳未完整响应" : "";
  const timeStr = validTime ? new Date(parsedTs).toLocaleString("zh-CN") : "未知";
  let reasonText = meta?.reason || "";
  if (reasonText === "no_valid_evidence") reasonText = "本次未取得有效线路证据";
  if (reasonText === "route_change_requires_two_daily_observations") {
    reasonText = meta?.pending_value
      ? `新观测到 ${meta.pending_value}，待下轮复测确认`
      : "路由变化待下轮复测确认";
  }
  const reasonStr = reasonText ? `；${reasonText}` : "";
  const displayVal = SHORT_ROUTE_MAP[value] || value;
  const isTight = (/[\u4e00-\u9fa5]/.test(displayVal) && displayVal.length >= 4) || displayVal.length >= 5;
  const detail = isStatic
    ? `已登记${viaNote}${partialNote}（静态路线）${reasonStr}`
    : `${status}${viaNote}${partialNote}；最近成功：${timeStr}${reasonStr}`;

  return {
    displayVal,
    tone,
    isTight,
    toneClass: tone + (isTight ? " is-tight" : ""),
    status,
    detail,
    partial,
    isStatic,
    isStale: stale,
  };
}

export function resolveCell(record, carrier, nowMs = Date.now()) {
  const resolved = resolveRouteDisplay(record?.[carrier], record?.carrier_meta?.[carrier], nowMs);
  return [resolved.displayVal, resolved.toneClass, resolved.detail];
}

export function detectCarrierByText(text, fallbackIdx) {
  const s = String(text || "");
  if (s.includes("电信")) return ["telecom", "电信"];
  if (s.includes("联通")) return ["unicom", "联通"];
  if (s.includes("移动")) return ["mobile", "移动"];
  return CARRIERS[fallbackIdx] || null;
}

export function detectCurrencyFlag(text) {
  const t = String(text || "").trim();
  if (/^(C\$|CA\$|CAD)/i.test(t) || /\bCAD\b/i.test(t)) return "ca";
  if (/^(HK\$|HKD)/i.test(t) || /\bHKD\b/i.test(t)) return "hk";
  if (/^(€|EUR)/i.test(t) || /\bEUR\b/i.test(t)) return "eu";
  if (/^(£|GBP)/i.test(t) || /\bGBP\b/i.test(t)) return "gb";
  if (/\bJPY\b/i.test(t)) return "jp";
  if (/^(¥|￥|CNY|RMB)/i.test(t) || /\b(CNY|RMB)\b/i.test(t)) return "cn";
  if (/^(\$|US\$|USD)/i.test(t) || /\bUSD\b/i.test(t)) return "us";
  return "us";
}

export function detectHealthMetric(label, idx) {
  const t = String(label || "").trim().toLowerCase();
  if (t.includes("cpu")) return "cpu";
  if (t.includes("内存") || t.includes("mem") || t.includes("ram")) return "ram";
  if (t.includes("磁盘") || t.includes("disk") || t.includes("storage")) return "disk";
  if (t.includes("负载") || t.includes("load")) return "load";
  return ["cpu", "ram", "disk", "load"][idx] || "cpu";
}
