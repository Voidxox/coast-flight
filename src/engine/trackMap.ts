import { clamp, DEG, type TrackPoint } from './flight.ts';

export const STREETS = { west: 104.02, south: 30.565, east: 104.127, north: 30.705 };

export function mercator(lon: number, lat: number, z: number) {
  const size = 256 * 2 ** z;
  const sin = Math.sin(lat * DEG);
  return { x: (lon + 180) / 360 * size, y: (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

// 讲评底图和航迹用同一个像素比例。按本次航迹选择图层和比例尺，不截断比例尺的显示长度。
export function reviewMap(track: readonly TrackPoint[]) {
  const width = 900, height = 360, pad = 54;
  const world = track.map(p => mercator(p.lon, p.lat, 0));
  const xs = world.map(p => p.x), ys = world.map(p => p.y);
  const west = Math.min(...xs), east = Math.max(...xs), north = Math.min(...ys), south = Math.max(...ys);
  const fit = Math.min((width - 2 * pad) / (east - west), (height - 2 * pad) / (south - north));
  const z = clamp(Math.floor(Math.log2(fit)), 0, 16);
  const zoom = Math.min(2 ** (z + 1), fit);
  const cx = (west + east) / 2, cy = (north + south) / 2;
  const line = world.map(p => ({ x: (p.x - cx) * zoom + width / 2, y: (p.y - cy) * zoom + height / 2 }));
  const size = 256 * zoom / 2 ** z;
  const left = cx * zoom - width / 2, top = cy * zoom - height / 2;
  const nw = mercator(STREETS.west, STREETS.north, 0), se = mercator(STREETS.east, STREETS.south, 0);
  const streets = {
    x: nw.x * zoom - left, y: nw.y * zoom - top,
    width: (se.x - nw.x) * zoom, height: (se.y - nw.y) * zoom,
  };
  const tiles = [];
  for (let y = Math.floor(top / size); y * size < top + height; y++) {
    for (let x = Math.floor(left / size); x * size < left + width; x++) {
      if (x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) continue;
      tiles.push({
        src: `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        x: x * size - left, y: y * size - top,
      });
    }
  }
  const metersPerPixel = 40075016.686 / Math.cosh(Math.PI * (1 - cy / 128)) / (256 * zoom);
  const unit = 10 ** Math.floor(Math.log10(130 * metersPerPixel));
  const meters = [5, 2, 1].map(n => n * unit).find(n => n <= 130 * metersPerPixel)!;
  const label = meters >= 1000 ? `${meters / 1000} km` : `${meters} m`;
  return { line, tiles, streets, size, width, height, label, scale: meters / metersPerPixel };
}
