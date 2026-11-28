/** Pure heatmap calendar math, traffic history localStorage merge, and quantile levels. */

import { toLocalDateKey } from "./sao-format.js";

export const WEEKS = 38;
export const DAYS = WEEKS * 7;
export const MAX_HISTORY_KEYS = 420;
export const STORAGE_KEY = "komari-sao-traffic-history-v1";
export const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function loadTrafficHistory(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveTrafficHistory(map, storage = globalThis.localStorage) {
  try {
    if (!storage) return;
    const keys = Object.keys(map).sort();
    if (keys.length > MAX_HISTORY_KEYS) {
      const trimmed = {};
      for (const k of keys.slice(-MAX_HISTORY_KEYS)) trimmed[k] = map[k];
      storage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } else {
      storage.setItem(STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
}

export function mergeTrafficArchiveDays(currentMap, days) {
  if (!days || typeof days !== "object") return { map: currentMap, changed: false };
  const nextMap = { ...currentMap };
  let changed = false;
  for (const [dayKey, vals] of Object.entries(days)) {
    if (!vals || typeof vals !== "object") continue;
    const prev = nextMap[dayKey] || { up: 0, down: 0, total: 0 };
    const up = Math.max(Number(prev.up) || 0, Number(vals.up) || 0);
    const down = Math.max(Number(prev.down) || 0, Number(vals.down) || 0);
    const total = Math.max(Number(prev.total) || 0, Number(vals.total) || 0, up + down);
    if (up !== prev.up || down !== prev.down || total !== prev.total) {
      nextMap[dayKey] = { up, down, total };
      changed = true;
    }
  }
  return { map: nextMap, changed };
}

export function mergeTodayTotal(currentMap, domTodayBytes, now = new Date()) {
  if (domTodayBytes <= 0) return { map: currentMap, changed: false };
  const todayKey = toLocalDateKey(now);
  const cur = currentMap[todayKey] || { up: 0, down: 0, total: 0 };
  if (domTodayBytes > (Number(cur.total) || 0)) {
    return {
      map: { ...currentMap, [todayKey]: { up: cur.up || 0, down: cur.down || 0, total: domTodayBytes } },
      changed: true,
    };
  }
  return { map: currentMap, changed: false };
}

/** Compute dynamic calendar week span [minWeeks, maxWeeks] from active history days. */
export function computeDynamicWeeks(dailyMap, now = new Date(), { minWeeks = 13, maxWeeks = WEEKS, padWeeks = 4 } = {}) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayDowMon = (today.getDay() + 6) % 7;
  const curMonday = new Date(today);
  curMonday.setDate(today.getDate() - todayDowMon);

  let earliestMonday = null;
  for (const [k, v] of Object.entries(dailyMap || {})) {
    if (!v || typeof v !== "object") continue;
    const total = Math.max(Number(v.total) || 0, (Number(v.up) || 0) + (Number(v.down) || 0));
    if (total <= 0) continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
    if (!m) continue;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getTime() > today.getTime()) continue;
    const dowMon = (d.getDay() + 6) % 7;
    const mon = new Date(d);
    mon.setDate(d.getDate() - dowMon);
    if (!earliestMonday || mon.getTime() < earliestMonday.getTime()) {
      earliestMonday = mon;
    }
  }
  if (!earliestMonday) return minWeeks;
  const spanWeeks = Math.max(1, Math.floor((curMonday.getTime() - earliestMonday.getTime()) / (7 * 86400_000)) + 1);
  return Math.max(minWeeks, Math.min(maxWeeks, spanWeeks + padWeeks));
}

export function buildCalendarSlots(dailyMap, now = new Date(), weeks = WEEKS) {
  const weekCount = Math.max(1, Number(weeks) || WEEKS);
  const totalDays = weekCount * 7;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDateKey(today);
  const todayDowMon = (today.getDay() + 6) % 7;

  const endDate = new Date(today);
  endDate.setDate(today.getDate() + (6 - todayDowMon));

  const startDate = new Date(endDate);
  startDate.setDate(endDate.getDate() - (totalDays - 1));

  const slots = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    const key = toLocalDateKey(d);
    const isFuture = d.getTime() > today.getTime();
    const rec = dailyMap[key] || { up: 0, down: 0 };
    const up = Number(rec.up) || 0;
    const down = Number(rec.down) || 0;
    const total = Math.max(Number(rec.total) || 0, up + down);
    slots.push({
      index: i,
      weekIndex: Math.floor(i / 7),
      date: d,
      key,
      dow: d.getDay(),
      isFuture,
      isToday: key === todayKey,
      up,
      down,
      total,
    });
  }
  return { slots, todayKey, weeks: weekCount };
}

export function computeHeatmapLevels(values) {
  const nonZero = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (nonZero.length === 0) return () => 0;
  const maxVal = nonZero[nonZero.length - 1];
  const q1 = nonZero.length >= 4 ? nonZero[Math.floor(nonZero.length * 0.25)] : maxVal * 0.25;
  const q2 = nonZero.length >= 4 ? nonZero[Math.floor(nonZero.length * 0.5)] : maxVal * 0.5;
  const q3 = nonZero.length >= 4 ? nonZero[Math.floor(nonZero.length * 0.75)] : maxVal * 0.75;
  return (v) => {
    if (v <= 0) return 0;
    if (v <= q1 && q1 < maxVal) return 1;
    if (v <= q2 && q2 < maxVal) return 2;
    if (v <= q3 && q3 < maxVal) return 3;
    return 4;
  };
}

export function buildMonthLabels(slots, weeks = Math.round(slots.length / 7)) {
  const weekCount = Math.max(1, Number(weeks) || WEEKS);
  const spans = Array(weekCount).fill("");
  let lastMonth = -1;
  let lastFilledIdx = -1;
  for (let w = 0; w < weekCount; w++) {
    const slot = slots[w * 7];
    if (!slot) continue;
    const m = slot.date.getMonth();
    if (m !== lastMonth && (w === 0 || w - lastFilledIdx >= 3)) {
      spans[w] = `${m + 1}月`;
      lastMonth = m;
      lastFilledIdx = w;
    }
  }
  return spans;
}
