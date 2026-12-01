/** Pure heatmap calendar math, traffic history localStorage merge, and quantile levels. */

import { pad2, toCstDateKey, toCstParts } from "./sao-format.js";

const DAY_MS = 24 * 3600 * 1000;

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
  const todayKey = toCstDateKey(now);
  const cur = currentMap[todayKey] || { up: 0, down: 0, total: 0 };
  if (domTodayBytes > (Number(cur.total) || 0)) {
    return {
      map: { ...currentMap, [todayKey]: { up: cur.up || 0, down: cur.down || 0, total: domTodayBytes } },
      changed: true,
    };
  }
  return { map: currentMap, changed: false };
}

export function buildCalendarSlots(dailyMap, now = new Date()) {
  const todayParts = toCstParts(now);
  const todayUtcMs = Date.UTC(todayParts.year, todayParts.month, todayParts.day);
  const todayKey = `${todayParts.year}-${pad2(todayParts.month + 1)}-${pad2(todayParts.day)}`;
  const todayDowMon = (todayParts.dow + 6) % 7;

  const endUtcMs = todayUtcMs + (6 - todayDowMon) * DAY_MS;
  const startUtcMs = endUtcMs - (DAYS - 1) * DAY_MS;

  const slots = [];
  for (let i = 0; i < DAYS; i++) {
    const slotUtcMs = startUtcMs + i * DAY_MS;
    const d = new Date(slotUtcMs);
    const key = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    const isFuture = slotUtcMs > todayUtcMs;
    const rec = dailyMap[key] || { up: 0, down: 0 };
    const up = Number(rec.up) || 0;
    const down = Number(rec.down) || 0;
    const total = Math.max(Number(rec.total) || 0, up + down);
    slots.push({
      index: i,
      weekIndex: Math.floor(i / 7),
      date: d,
      key,
      dow: d.getUTCDay(),
      isFuture,
      isToday: key === todayKey,
      up,
      down,
      total,
    });
  }
  return { slots, todayKey };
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

export function buildMonthLabels(slots) {
  const spans = Array(WEEKS).fill("");
  let lastMonth = -1;
  let lastFilledIdx = -1;
  for (let w = 0; w < WEEKS; w++) {
    const m = slots[w * 7].date.getUTCMonth();
    if (m !== lastMonth && (w === 0 || w - lastFilledIdx >= 3)) {
      spans[w] = `${m + 1}月`;
      lastMonth = m;
      lastFilledIdx = w;
    }
  }
  return spans;
}
