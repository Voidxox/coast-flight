export type RegionId = 'tianfu' | 'jingrong' | 'jinjiang';
export type FlightView = 'chase' | 'cockpit' | 'orbit';
export type WeatherId = 'sunset' | 'day' | 'mist';
export interface FlightState { region: RegionId; lon: number; lat: number; altitude: number; heading: number; pitch: number; roll: number; speed: number; throttle: number; assist: boolean; elapsed: number; distance: number; maxAltitude: number; verticalSpeed: number; crashed: boolean }
export interface FlightInput { pitch?: number; roll?: number; yaw?: number; throttle?: number }
export interface TrackPoint { lon: number; lat: number; altitude: number; elapsed?: number; speed?: number; agl?: number | null }
export interface Landmark { name: string; lon: number; lat: number; altitude: number }
export interface CourseGate { index: number; distance: number; lon: number; lat: number; altitude: number; heading: number }
export type Vec3 = [number, number, number];
export interface GroundGrid { lon: number; lat: number; points: readonly { height: number }[] }
export const GRID_RADIUS = 16, GRID_STEP = .0004;
export const DEG = Math.PI / 180;
export const REGIONS = {
  // 天府广场，成都市中心城区，地面海拔约 500 m，低空可看清街道肌理。
  tianfu: { name: '天府广场', area: '成都中心城区', lon: 104.066, lat: 30.657, altitude: 800, heading: 0 },
  // 交子公园金融城，南部新区天府大道一线。
  jingrong: { name: '金融城', area: '成都南部新区', lon: 104.070, lat: 30.578, altitude: 780, heading: 0 },
  // 合江亭至九眼桥锦江走廊。
  jinjiang: { name: '锦江走廊', area: '成都锦江沿岸', lon: 104.084, lat: 30.644, altitude: 760, heading: 45 }
};
export interface Course {
  title: string;
  objective: string;
  minAltitude: number;
  minAgl: number;
  minDistance: number;
}
export interface CourseVerdict {
  passed: boolean;
  reasons: string[];
  minAltitudeSeen: number;
  minAglSeen: number | null;
  distance: number;
}
export const COURSES: Record<RegionId, Course> = {
  tianfu: { title: '中心城区低空认知', objective: '在天府广场上空保持海拔不低于 620 m、离地不低于 100 m，向北飞出不少于 2 km。', minAltitude: 620, minAgl: 100, minDistance: 2000 },
  jingrong: { title: '南部新区走廊', objective: '沿天府大道保持海拔不低于 620 m、离地不低于 100 m，向北飞出不少于 2 km。', minAltitude: 620, minAgl: 100, minDistance: 2000 },
  jinjiang: { title: '锦江沿岸预演', objective: '沿锦江保持海拔不低于 620 m、离地不低于 80 m，向东北飞出不少于 2 km。', minAltitude: 620, minAgl: 80, minDistance: 2000 },
};
export const WEATHERS: Record<WeatherId, { label: string; desc: string }> = {
  sunset: { label: '暮色', desc: '低角度暖阳，城区轮廓层次清晰' },
  day: { label: '晴日', desc: '高能见度日光，视野通透开阔' },
  mist: { label: '轻雾', desc: '川西盆地轻雾，适合仪表保持练习' },
};
export const LANDMARKS: readonly Landmark[] = [
  { name: '天府广场', lon: 104.0658, lat: 30.6574, altitude: 555 },
  { name: '339 熊猫塔', lon: 104.09202, lat: 30.664693, altitude: 830 },
  { name: '春熙路 · 太古里', lon: 104.0815, lat: 30.6537, altitude: 585 },
  { name: '合江亭', lon: 104.0846, lat: 30.6458, altitude: 548 },
  { name: '安顺廊桥', lon: 104.083351, lat: 30.644198, altitude: 509 },
  { name: '交子双子塔', lon: 104.062266, lat: 30.585042, altitude: 707 },
  { name: '环球中心', lon: 104.0637, lat: 30.5692, altitude: 620 },
];
export function courseGates(region: RegionId): CourseGate[] {
  const r = REGIONS[region];
  const h = r.heading * DEG;
  return [700, 1400, 2100].map((distance, index) => {
    const lat = r.lat + (distance * Math.cos(h)) / 6378137 / DEG;
    const lon = r.lon + (distance * Math.sin(h)) / (6378137 * Math.cos(r.lat * DEG)) / DEG;
    return { index: index + 1, distance, lon, lat, altitude: r.altitude, heading: h };
  });
}
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
// 同一批高程样本由南到北逐行排列。区域外或相邻点缺失时保持未知，不拿远处的高度判触地。
export function groundAt(grid: GroundGrid, lon: number, lat: number): number | null {
  const x = (lon - grid.lon) / GRID_STEP + GRID_RADIUS;
  const y = (lat - grid.lat) / GRID_STEP + GRID_RADIUS;
  const width = 2 * GRID_RADIUS + 1;
  if (x < 0 || y < 0 || x >= width - 1 || y >= width - 1) return null;
  const index = Math.floor(y) * width + Math.floor(x);
  const dx = x - Math.floor(x), dy = y - Math.floor(y);
  const p = grid.points;
  const south = p[index].height * (1 - dx) + p[index + 1].height * dx;
  const north = p[index + width].height * (1 - dx) + p[index + width + 1].height * dx;
  const height = south * (1 - dy) + north * dy;
  return Number.isFinite(height) ? height : null;
}
export function createFlight(region: RegionId = 'tianfu'): FlightState {
  if (!Object.hasOwn(REGIONS, region)) throw new Error('未知空域');
  const r = REGIONS[region];
  return { region, lon: r.lon, lat: r.lat, altitude: r.altitude, heading: r.heading * DEG, pitch: 0, roll: 0, speed: 160, throttle: .55, assist: true, elapsed: 0, distance: 0, maxAltitude: r.altitude, verticalSpeed: 0, crashed: false };
}
export function stepFlight(s: FlightState, input: FlightInput, dt: number, ground: number | null = null) {
  if (!Number.isFinite(dt) || dt < 0 || dt > .1) throw new Error('飞行步长超出范围');
  if (s.crashed || dt === 0) return s;
  const pitch = clamp(input.pitch || 0, -1, 1), roll = clamp(input.roll || 0, -1, 1), yaw = clamp(input.yaw || 0, -1, 1);
  s.throttle = clamp(s.throttle + (input.throttle || 0) * .22 * dt, 0, 1);
  // 辅助模式在松开输入后缓慢回正；关闭后保留姿态，避免瞬间重置飞机。
  if (s.assist) {
    s.pitch += (pitch * 35 * DEG - s.pitch) * (1 - Math.exp(-1.35 * dt));
    s.roll += (roll * 65 * DEG - s.roll) * (1 - Math.exp(-1.75 * dt));
  } else {
    s.pitch = clamp(s.pitch + pitch * .38 * dt, -75 * DEG, 75 * DEG);
    s.roll = clamp(s.roll + roll * .80 * dt, -80 * DEG, 80 * DEG);
  }
  const targetSpeed = 65 + s.throttle * 240;
  s.speed = clamp(s.speed + ((targetSpeed - s.speed) * .13 - 9.81 * Math.sin(s.pitch)) * dt, 35, 340);
  s.heading = ((s.heading + (9.81 * Math.tan(s.roll) / Math.max(s.speed, 65) + yaw * .17) * dt) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  // 低速下沉与转弯损失只用于娱乐操控，不表示真实战机的气动性能。
  const sink = Math.max(0, 85 - s.speed) * .45 + (1 - Math.cos(s.roll)) * 3;
  s.verticalSpeed = s.speed * Math.sin(s.pitch) - sink;
  s.altitude = clamp(s.altitude + s.verticalSpeed * dt, -200, 18000);
  const horizontal = s.speed * Math.cos(s.pitch) * dt;
  s.lat = clamp(s.lat + horizontal * Math.cos(s.heading) / 6378137 / DEG, -84, 84);
  s.lon = ((s.lon + horizontal * Math.sin(s.heading) / (6378137 * Math.cos(s.lat * DEG)) / DEG + 540) % 360) - 180;
  s.elapsed += dt;
  s.distance += s.speed * dt;
  s.maxAltitude = Math.max(s.maxAltitude, s.altitude);
  // 仅在地形高度已知时判断碰撞，未加载的瓦片不能被当作零高度地面。
  if (ground !== null && Number.isFinite(ground) && s.altitude <= ground + 3) {
    s.altitude = ground + 3;
    s.crashed = true;
  }
  return s;
}
export function flightBasis(s: FlightState): { forward: Vec3; right: Vec3; up: Vec3 } {
  const h = s.heading, p = s.pitch, r = s.roll;
  const forward: Vec3 = [Math.sin(h)*Math.cos(p), Math.cos(h)*Math.cos(p), Math.sin(p)];
  const right0 = [Math.cos(h), -Math.sin(h), 0];
  const up0 = [-Math.sin(h)*Math.sin(p), -Math.cos(h)*Math.sin(p), Math.cos(p)];
  return { forward, right: right0.map((v,i)=>v*Math.cos(r)-up0[i]*Math.sin(r)) as Vec3, up: up0.map((v,i)=>v*Math.cos(r)+right0[i]*Math.sin(r)) as Vec3 };
}
export function trackGeoJSON(track: readonly TrackPoint[], region: RegionId) {
  if (!Array.isArray(track) || track.length < 2) throw new Error('飞行后再导出航迹');
  return { type:'FeatureCollection', features:[{type:'Feature',properties:{name:REGIONS[region]?.name || region,altitudeUnit:'meters',coordinateSystem:'WGS84'},geometry:{type:'LineString',coordinates:track.map(p=>[p.lon,p.lat,p.altitude])}}] };
}
// 课目是否通过只看触地、最低海拔、最低离地和最低航程，地形未知时不把离地高度算作违规。
export function evaluateCourse(course: Course, sample: { crashed: boolean; distance: number; minAltitudeSeen: number; minAglSeen: number | null; altitudeViolated: boolean; aglViolated: boolean }): CourseVerdict {
  const reasons: string[] = [];
  if (sample.crashed) reasons.push('发生触地，课目中止');
  if (sample.altitudeViolated) reasons.push(`飞行中海拔低于课目要求 ${course.minAltitude} m`);
  if (sample.aglViolated) reasons.push(`飞行中离地低于课目要求 ${course.minAgl} m`);
  if (sample.distance < course.minDistance) reasons.push(`航程不足 ${(course.minDistance / 1000).toFixed(1)} km`);
  return {
    passed: reasons.length === 0,
    reasons: reasons.length ? reasons : [sample.minAglSeen === null ? '航程与海拔达标，未获取离地高度' : '完成最低航程，未触地，高度保持符合课目要求'],
    minAltitudeSeen: sample.minAltitudeSeen,
    minAglSeen: sample.minAglSeen,
    distance: sample.distance,
  };
}
