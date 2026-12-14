import { decoded, patrons } from './atlas.ts';
import type { Team } from '../contracts/index.ts';
import { seededRandom } from './court.ts';

// Cached grandstand art for browsers using the software renderer. Sections
// are projected independently along all four edges of the playing surface.
export function grandstand(team?: Team) {
  const sheet = document.createElement('canvas');
  sheet.width = 2048;
  sheet.height = 690;
  const c = sheet.getContext('2d')!,
    rng = seededRandom(1948);
  const main = team?.color ?? '#23629b',
    trim = team?.accent ?? '#ff7637';
  const tops = [
    main,
    main,
    '#d9dee2',
    '#f7f6f2',
    '#99999b',
    '#405c71',
    '#282c36',
    '#272a2b',
    '#374253',
    trim,
    '#151b29',
  ];
  const skins = ['#744632', '#d09976', '#a3684d', '#673e30', '#ddb095', '#c69474'];
  const pick = (colors: string[]) => colors[Math.floor(rng() * colors.length)];
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const oval = (color: string, x: number, y: number, w: number, h: number) => {
    c.beginPath();
    c.fillStyle = color;
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    c.fill();
  };
  rect('#0b1423', 0, 0, 2048, 690);
  if (decoded(patrons)) {
    const photo = patrons;
    const tier = (y: number, height: number, count: number, offset: number) => {
      const width = 2048 / count;
      for (let col = 0; col < count; col++) {
        const x = col * width;
        c.save();
        c.translate(x + width / 2, y);
        if (col % 2) c.scale(-1, 1);
        const sw = Math.floor(photo.width * .425);
        const sx = Math.floor((offset + col * .217) % .56 * photo.width);
        c.drawImage(photo, sx, 0, sw, photo.height, -width / 2, 0, width + 1, height);
        // Aisle with concrete treads, small step lights and hand rails.
        const stair = -width / 2;
        rect('#111720', stair, 0, 39, height);
        for (let j=0; j<20; j++){
          const step = Math.floor(height * j / 20);
          rect('#303947',stair,step,39,4);
          rect('#a8a9ac',stair,step,39,1);
          if (j%2) rect('#ffeac6',stair+3,step+1,6,2);
        }
        rect('#81898d',stair+20,0,2,height);
        rect('#10141a',stair+22,0,2,height);
        c.restore();
      }
    };
    tier(0,202,6,.1);
    tier(236,385,4,.35);
    const lights = c.createLinearGradient(0,0,2048,0);
    for (let i=0; i<=16; i++) lights.addColorStop(i/16,i%2?'#10193700':'#070b1b65');
    c.fillStyle=lights;
    c.fillRect(0,0,2048,615);
  } else for (let row = 0; row < 21; row++) {
    const y = 13 + row * 26 + (row >= 7 ? 55 : 0);
    rect('#394355', 0, y + 15, 2048, 3);
    for (let col = 0; col < 64; col++) {
      const x = col * 32 + 16 + (rng() - 0.5) * 7;
      if (col % 16 === 0 || col % 16 === 15) {
        rect('#212c3d', col * 32, y - 9, 32, 26);
        rect('#8897ac', col * 32, y + 7, 32, 2);
        if (col % 16 === 0) rect('#ffedbe', col * 32 + 5, y + 4, 5, 3);
        continue;
      }
      const y0 = y + rng() * 8;
      rect('#0e1927', x - 14, y0, 28, 28);
      if (rng() < 0.04) continue;
      const shirt = pick(tops),
        skin = pick(skins),
        hair = pick(['#1d181a', '#583827', '#231c1a', '#b48958']);
      const w = 10 + rng() * 4;
      oval(shirt, x, y0 + 16, w, 11);
      rect(shirt, x - w, y0 + 17, w * 2, 13);
      rect('#00000044', x - w, y0 + 16, 4, 14);
      rect('#00000033', x + w - 5, y0 + 15, 5, 15);
      rect(skin, x - 3, y0, 6, 10);
      oval(skin, x, y0, 6, 8);
      oval('#04080d33', x + 2, y0 + 3, 4, 5);
      if (rng() > 0.1) oval(hair, x, y0 - 5, 6.4, 3 + rng() * 2);
      if (rng() < 0.2) {
        rect(main, x - 6, y0 - 7, 12, 5);
        rect(trim, x - 7, y0 - 3, 15, 1);
      }
      if (rng() < 0.31) {
        c.fillStyle = '#f8f7ff';
        c.font = 'bold 10px Arial';
        c.textAlign = 'center';
        c.fillText(String(1 + Math.floor(rng() * 41)), x, y0 + 24);
      }
      if (rng() < 0.2) rect(skin, x + 7, y0 + 17, 4, 10);
    }
  }
  const shade = c.createLinearGradient(0, 0, 0, 690);
  shade.addColorStop(0, '#030717ef');
  shade.addColorStop(0.4, '#04091cbb');
  shade.addColorStop(0.87, '#050d205c');
  shade.addColorStop(1, '#04091a65');
  c.fillStyle = shade;
  c.fillRect(0, 0, 2048, 690);
  for (let i = 0; i < 135; i++) {
    const x = rng() * 2048,
      y = rng() * 510;
    rect('#bde4ffb5', x, y, 2, 2);
    if (i % 7 === 0) {
      const g = c.createRadialGradient(x, y, 0, x, y, 17);
      g.addColorStop(0, '#ddf3ffda');
      g.addColorStop(0.2, '#94d5ff47');
      g.addColorStop(1, '#2382ef00');
      c.fillStyle = g;
      c.fillRect(x - 17, y - 17, 34, 34);
    }
  }
  const ribbon = (y: number, h: number, word: string) => {
    rect('#070e18', 0, y - 9, 2048, h + 20);
    rect(main, 0, y, 2048, h);
    const sheen=c.createLinearGradient(0,y,0,y+h);
    sheen.addColorStop(0, '#5485cf41');
    sheen.addColorStop(.48, '#03153540');
    sheen.addColorStop(1,'#01071b9f');
    c.fillStyle=sheen;
    c.fillRect(0,y,2048,h);
    rect('#ffffffa9', 0, y, 2048, 2);
    rect(trim, 0, y + h - 4, 2048, 4);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'italic 1000 ' + Math.round(h * 0.57) + 'px Arial';
    for (let i = 0; i < 4; i++) {
      const x = 256 + i * 512;
      c.fillStyle = 'white';
      c.shadowColor = '#cceaff';
      c.shadowBlur = 5;
      c.fillText(i % 2 ? word : 'HARDWOOD  DYNASTY', x, y + h * 0.52, 406);
      c.shadowBlur = 0;
      for (let j = -1; j <= 1; j++) {
        c.save();
        c.translate(x + 247 + j * 13, y + 9);
        c.transform(1, 0, -0.34, 1, 0, 0);
        rect(j === 0 ? 'white' : trim, -3, 0, 7, h - 18);
        c.restore();
      }
    }
    for (let i = 0; i < h; i += 3) rect('#050b1e36', 0, y + i, 2048, 1);
  };
  ribbon(203, 36, (team?.name ?? 'DYNASTY').toUpperCase());
  ribbon(615, 64, (team?.city ?? 'HOME COURT').toUpperCase());
  for (let x = 0; x < 2048; x += 3) rect('#030c1935',x,615,1,64);
  return sheet;
}
