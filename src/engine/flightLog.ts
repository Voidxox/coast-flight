import type { CourseVerdict, RegionId } from './flight';

export interface SortieRecord {
  region: RegionId;
  passed: boolean;
  distance: number;
  duration: number;
  minAltitude: number;
  minAgl: number | null;
  timestamp: number;
}

export interface RegionProgress {
  passed: boolean;
  attempts: number;
  bestDistance: number;
}

const STORAGE_KEY = 'coast-flight:log:v1';
const MAX_RECORDS = 12;

export function parseFlightLog(raw: string | null): SortieRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SortieRecord => (
      item && typeof item === 'object'
      && ['tianfu', 'jingrong', 'jinjiang'].includes(item.region)
      && typeof item.passed === 'boolean'
      && Number.isFinite(item.distance)
      && Number.isFinite(item.duration)
      && Number.isFinite(item.minAltitude)
      && (item.minAgl === null || Number.isFinite(item.minAgl))
      && Number.isFinite(item.timestamp)
    )).slice(0, MAX_RECORDS);
  } catch {
    return [];
  }
}

export function loadFlightLog(): SortieRecord[] {
  try {
    return typeof localStorage === 'undefined' ? [] : parseFlightLog(localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

export function appendSortie(records: readonly SortieRecord[], region: RegionId, verdict: CourseVerdict, duration: number, timestamp = Date.now()): SortieRecord[] {
  const entry: SortieRecord = {
    region,
    passed: verdict.passed,
    distance: Math.round(verdict.distance),
    duration: Math.round(duration),
    minAltitude: Math.round(verdict.minAltitudeSeen),
    minAgl: verdict.minAglSeen === null ? null : Math.round(verdict.minAglSeen),
    timestamp,
  };
  return [entry, ...records].slice(0, MAX_RECORDS);
}

export function saveFlightLog(records: readonly SortieRecord[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
    }
  } catch {
    // 隐私模式或配额受限时静默降级
  }
}

export function summarizeProgress(records: readonly SortieRecord[]): Record<RegionId, RegionProgress> {
  const summary: Record<RegionId, RegionProgress> = {
    tianfu: { passed: false, attempts: 0, bestDistance: 0 },
    jingrong: { passed: false, attempts: 0, bestDistance: 0 },
    jinjiang: { passed: false, attempts: 0, bestDistance: 0 },
  };
  for (const r of records) {
    const slot = summary[r.region];
    if (!slot) continue;
    slot.attempts += 1;
    if (r.passed) slot.passed = true;
    if (r.distance > slot.bestDistance) slot.bestDistance = r.distance;
  }
  return summary;
}
