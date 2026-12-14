import type { Team } from '../contracts/index.ts';
import { seededRandom } from './court.ts';
import { decoded, patrons } from './atlas.ts';

// Shared metric layout for WebGL and Canvas. The eight sections meet at
// mitred corners. The seat pitch stays constant as the upper rows widen.
export type Fan = {
  x: number; z: number; tile: number; width: number; height: number;
  phase: number; brightness: number; energy: number;
};
export type Row = {
  d: number; y: number; half: number; fans: Fan[]; aisles: number[];
};
export type Section = {
  x: number; z: number; nx: number; nz: number; half: number;
  rows: Row[]; panels: number;
};

const flare = Math.tan(Math.PI / 8);
export function span(section: Section, d: number) {
  return section.half + d * flare;
}

export function point(s: Section, d: number, u: number, y: number): [number, number, number] {
  return [s.x + d * s.nx - u * s.nz, y, s.z + d * s.nz + u * s.nx];
}

export const ribbons = [
  { depth: 0, y: 0, height: .88 },
  { depth: 9.71, y: 5.83, height: 1.07 },
];
export const rowDepth = .79;
export const lowerRows = 12;

export function seatingPlan(seed = 1876): Section[] {
  const rng = seededRandom(seed);
  const sections: Section[] = [];
  const occupied: Fan[][] = Array.from({ length: 64 }, () => []);
  function cast(x: number, z: number) {
    // Check across section boundaries too. Spectators with arms up are
    // particularly noticeable, so reserve more room between those poses.
    let best = 0, bestDistance = -1;
    for (let tries = 0; tries < 40; tries++) {
      const tile = Math.floor(rng() * (rng() < .35 ? 64 : 56));
      let distance = Infinity;
      for (const f of occupied[tile]) {
        distance = Math.min(distance, (f.x - x) ** 2 + (f.z - z) ** 2);
      }
      if (distance > (tile === 27 || tile === 31 || tile >= 56 ? 25 : 11.56)) return tile;
      if (distance > bestDistance) { best = tile; bestDistance = distance; }
    }
    return best;
  }
  const length = 17.3, width = 10.5, bevel = 1.9;
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const nx = Math.cos(angle), nz = Math.sin(angle);
    const corner = i % 2 === 1;
    const x = corner ? Math.sign(nx) * (length - bevel / 2) : length * nx;
    const z = corner ? Math.sign(nz) * (width - bevel / 2) : width * nz;
    const half = corner ? bevel / Math.SQRT2 : i % 4 === 0 ? width - bevel : length - bevel;
    const section: Section = { x, z, nx, nz, half, rows: [], panels: corner ? 1 : i % 4 === 0 ? 2 : 4 };
    sections.push(section);

    for (let j = 0; j < 25; j++) {
      const upper = j >= lowerRows;
      const level = upper ? j - lowerRows : j;
      const d = (upper ? 10.49 : .68) + level * rowDepth;
      const y = (upper ? 6.96 : .18) + level * (upper ? .49 : .404);
      const w = span(section, d);
      const row: Row = { d, y, half: w, fans: [], aisles: [] };
      const blocks = corner ? (upper ? 2 : 1) : (i % 4 === 0 ? 3 : 4) + (upper ? 1 : 0);
      const pitch = 2 * w / blocks;
      for (let b = 0; b < blocks; b++) {
        const start = b * pitch - w;
        const left = start + (b === 0 ? .13 : .58);
        const right = start + pitch - (b === blocks - 1 ? .13 : .58);
        if (b !== 0) row.aisles.push(start);
        const count = Math.max(1, Math.round((right - left) / .644));
        for (let seat = 0; seat < count; seat++) {
          const u = left + (seat + .5 + (rng() - .5) * .088) * (right - left) / count;
          const [fx,,fz] = point(section, d + (rng() - .5) * .115, u, y);
          const tile = cast(fx, fz);
          const raised = tile === 27 || tile === 31 || tile >= 56;
          const h = (raised ? 1.56 : 1.355) + rng() * .193;
          const glow = (.88 + .12 * Math.cos(u * .77 + i)) * (.81 + rng() * .35);
          const light = upper ? .405 - level * .017 : .837 - level * .033;
          const fan = {
            x: fx, z: fz, tile, height: h,
            width: (rng() > .5 ? 1 : -1) * (.908 + rng() * .11),
            phase: rng() * Math.PI * 2,
            energy: raised ? 1 : Math.pow(rng(), 1.8),
            brightness: Math.min(1, glow * light),
          };
          occupied[tile].push(fan);
          row.fans.push(fan);
        }
      }
      section.rows.push(row);
    }
  }
  return sections;
}

// Color the bright fan shirts for the home market. Limit changes to known
// garments and their color ranges to preserve faces and other details.
export function fanSheet(team?: Team) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 1792;
  const c = canvas.getContext('2d')!;
  if (!decoded(patrons)) return canvas;
  c.drawImage(patrons, 0, 0, canvas.width, canvas.height);
  if (!team) return canvas;
  const color = parseInt(team.color.replace('#', ''), 16);
  const trim = parseInt(team.accent.replace('#', ''), 16);
  for (const tile of [1, 6, 10, 13, 17, 22, 27, 31, 38, 54, 58, 61]) {
    const ox = tile % 8 * 160, oy = Math.floor(tile / 8) * 224 + 46;
    const image = c.getImageData(ox, oy, 160, 90);
    const rgb = image.data;
    const dye = tile === 6 || tile === 17 || tile === 54 ? trim : color;
    const blue = tile === 10 || tile === 22 || tile === 27;
    for (let p = 0; p < rgb.length; p += 4) {
      const r = rgb[p], g = rgb[p + 1], b = rgb[p + 2];
      const chroma = blue ? b - r : (tile === 58 ? r - g : r - b);
      const strength = Math.min(1, Math.max(0, (chroma - 65) / 58));
      if (!strength || (!blue && b > (r * .32))) continue;
      const luma = Math.max(r, g, b) / 230;
      for (let k = 0; k < 3; k++) {
        const target = ((dye >> (16 - k * 8)) & 255) * .92 + 18;
        rgb[p + k] += (target * luma - rgb[p + k]) * strength;
      }
    }
    c.putImageData(image, ox, oy);
  }
  return canvas;
}

export function ledPanel(team?: Team, upper = false) {
  const board = document.createElement('canvas');
  board.width = 1024;
  board.height = 112;
  const c = board.getContext('2d')!;
  const trim = team?.accent ?? '#ff7637';
  c.fillStyle = '#08111d';
  c.fillRect(0, 0, 1024, 112);
  c.fillStyle = team?.color ?? '#20578f';
  c.fillRect(0, 9, 1024, 94);
  const shade = c.createLinearGradient(0, 9, 0, 103);
  shade.addColorStop(0, '#a5dfff22');
  shade.addColorStop(.54, '#07172c45');
  shade.addColorStop(1, '#040d1fb0');
  c.fillStyle = shade;
  c.fillRect(0, 9, 1024, 94);
  c.fillStyle = trim;
  c.fillRect(0, 96, 1024, 5);
  c.fillStyle = '#eefaff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'italic 900 46px Arial';
  c.shadowColor = '#d1edff';
  c.shadowBlur = 4;
  c.fillText('HARDWOOD DYNASTY', 249, 54, 433);
  c.fillText((upper ? team?.name ?? 'DYNASTY' : team?.city ?? 'HOME COURT').toUpperCase(), 762, 54, 414);
  c.shadowBlur = 0;
  c.transform(1, 0, -.27, 1, 0, 0);
  for (const x of [510, 1019]) {
    for (const delta of [-13, 0, 13]) {
      c.fillStyle = delta ? trim : 'white';
      c.fillRect(x + delta, 24, 7, 58);
    }
  }
  c.resetTransform();
  c.fillStyle = '#00102439';
  for (let y = 8; y <= 100; y += 3) c.fillRect(0, y, 1024, 1);
  return board;
}
