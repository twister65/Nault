'use strict';

// Run manually with Node and ImageMagick 7. Generated assets are committed;
// application builds do not need ImageMagick.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'branding/nault-by-twister.png');
const magick = (...args) => execFileSync('magick', args, { maxBuffer: 12 * 1024 * 1024 });
const dest = p => {
  const full = path.join(root, p);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  return full;
};
// Remove the dark presentation background from the approved artwork while
// retaining its blue colours and antialiased edges. Keep the original PNG
// as the design reference. Only adaptive/maskable icons are composited.
const masterSize = 1254;
const rgb = magick(source, '-alpha', 'off', '-depth', '8', 'rgb:-');
if (rgb.length !== masterSize * masterSize * 3) throw new Error('Unexpected artwork size');
const rgba = Buffer.alloc(masterSize * masterSize * 4);
const clamp = value => Math.max(0, Math.min(255, Math.round(value)));
for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
  // The background is approximately RGB(13, 13, 20); blue artwork is
  // much brighter. Fade only edge pixels and remove the dark matte.
  const alpha = Math.max(0, Math.min(1, (rgb[i + 2] - 38) / 122));
  if (alpha !== 0) {
    for (let c = 0; c < 3; c++) {
      const matte = c === 2 ? 20 : 13;
      rgba[j + c] = clamp((rgb[i + c] - matte * (1 - alpha)) / alpha);
    }
    rgba[j + 3] = clamp(alpha * 255);
  }
}
const transparent = dest('branding/nault-by-twister-transparent.png');
execFileSync('magick', ['-size', masterSize + 'x' + masterSize,
  '-depth', '8', 'rgba:-', '-strip', '-define', 'png:color-type=6',
  '-define', 'png:bit-depth=8', transparent], { input: rgba });
const png = (p, size, maskable = false) => {
  const args = [transparent, '-strip', '-filter', 'Lanczos'];
  if (maskable) {
    const inner = Math.floor(size * 0.83);
    args.push('-resize', inner + 'x' + inner, '-background', '#101018',
      '-gravity', 'center', '-extent', size + 'x' + size, '-alpha', 'remove', '-alpha', 'off');
  } else {
    args.push('-resize', size + 'x' + size);
  }
  magick(...args, '-define', 'png:color-type=' + (maskable ? '2' : '6'),
    '-define', 'png:bit-depth=8', dest(p));
};

for (const size of [16, 32]) {
  const legacy = 'src/assets/favicon/favicon-' + size + 'x' + size + '.png';
  png(legacy, size);
  fs.copyFileSync(path.join(root, legacy), dest('src/assets/favicon/nault-twister-v2-' + size + 'x' + size + '.png'));
}
for (const size of [192, 512]) {
  const legacy = 'src/assets/favicon/android-chrome-' + size + 'x' + size + '.png';
  png(legacy, size);
  // New URL allows installed browsers to distinguish the new branding asset
  // from previously cached artwork. Keep old paths for older installations.
  fs.copyFileSync(path.join(root, legacy), dest('src/assets/favicon/nault-twister-v2-' + size + 'x' + size + '.png'));
}
png('src/assets/favicon/apple-touch-icon.png', 180);
fs.copyFileSync(path.join(root, 'src/assets/favicon/apple-touch-icon.png'),
  dest('src/assets/favicon/nault-twister-v2-180x180.png'));
png('src/assets/favicon/mstile-150x150.png', 150);
magick(transparent, '-strip', '-define', 'icon:auto-resize=256,128,64,48,32,16', dest('src/assets/favicon/favicon.ico'));
fs.copyFileSync(path.join(root, 'src/assets/favicon/favicon.ico'), dest('src/assets/favicon/nault-twister-v2.ico'));
png('desktop-app/assets/icon.png', 1024);
for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
  const file = 'desktop-app/assets/linux/' + size + 'x' + size + '.png';
  png(file, size);
}
// The alternate manifest uses maskable icons. Keep its existing URLs and scope.
for (const size of [72, 96, 128, 144, 152, 192, 384, 512]) {
  png('src/assets/icons/icon-' + size + 'x' + size + '.png', size, true);
}

// Trace the approved blue shapes for the monochrome pinned-tab icon and
// scalable SVG equivalents. The PNG master remains the source of truth.
const side = 512;
const pixels = magick(source, '-resize', side + 'x' + side + '!', '-channel', 'B', '-separate', '+channel', '-threshold', '45%', '-depth', '8', 'gray:-');
if (pixels.length !== side * side) throw new Error('Unexpected mask dimensions');
const isBlue = (x, y) => x >= 0 && x < side && y >= 0 && y < side && pixels[y * side + x] > 127;
const stride = side + 1;
const id = (x, y) => y * stride + x;
const edges = new Map();
function edge(x1, y1, x2, y2) {
  const from = id(x1, y1), to = id(x2, y2);
  if (!edges.has(from)) edges.set(from, []);
  edges.get(from).push(to);
}
for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
  if (!isBlue(x, y)) continue;
  if (!isBlue(x, y - 1)) edge(x, y, x + 1, y);
  if (!isBlue(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
  if (!isBlue(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
  if (!isBlue(x - 1, y)) edge(x, y + 1, x, y);
}
const xy = p => [p % stride, Math.floor(p / stride)];
function simplify(points, epsilon = 0.65) {
  if (points.length <= 2) return points;
  const [ax, ay] = points[0], [bx, by] = points.at(-1);
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  let max = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (d > max) { max = d; index = i; }
  }
  return max > epsilon ? simplify(points.slice(0, index + 1), epsilon).slice(0, -1).concat(simplify(points.slice(index), epsilon)) : [points[0], points.at(-1)];
}
let outlines = [];
while (edges.size) {
  const start = edges.keys().next().value;
  let current = start;
  const points = [xy(current)];
  do {
    const options = edges.get(current);
    if (!options?.length) throw new Error('Open mask contour');
    const next = options.pop();
    if (!options.length) edges.delete(current);
    current = next;
    points.push(xy(current));
  } while (current !== start);
  const area = Math.abs(points.slice(0, -1).reduce((a, [x, y], i) => a + x * points[i + 1][1] - y * points[i + 1][0], 0)) / 2;
  if (area < 5) continue;
  const simple = simplify(points);
  outlines.push('M' + simple.map(p => p.join(' ')).join('L') + 'Z');
}
if (outlines.length < 3) throw new Error('Mask does not contain expected shield and vortex');
const outline = outlines.join('');
const shape = color => '<path fill="' + color + '" fill-rule="evenodd" d="' + outline + '"/>';
const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">' + shape('#259DF4') + '</svg>\n';
const mask = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">' + shape('#000') + '</svg>\n';
const write = (p, contents) => fs.writeFileSync(dest(p), contents);
write('src/assets/favicon/safari-pinned-tab.svg', mask);
write('src/assets/favicon/nault-twister-v2-pinned-tab.svg', mask);
for (const name of ['nault-logo-solo.svg', 'nault-logo-solo-simple.svg']) write('src/assets/img/' + name, icon);
for (const [file, color, subtitle] of [['nault-logo.svg', '#1A202C', '#475569'], ['nault-logo-night-mode.svg', '#FFFFFF', '#B5B5C8']]) {
  write('src/assets/img/' + file, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 256"><g transform="scale(.5)">' + shape('#259DF4') + '</g><g font-family="Arial, Helvetica, sans-serif"><text x="286" y="127" font-size="108" font-weight="700" fill="' + color + '">Nault</text><text x="288" y="190" font-size="54" font-weight="500" fill="' + subtitle + '">by Twister</text></g></svg>\n');
}
write('branding/nault-by-twister.svg', icon);
// Link previews use an opaque canvas, rather than the transparent launcher icon.
// Use the bundled fonts and the exact approved transparent master.
magick('-size', '1280x640', 'xc:#F4FAFF',
  '(', transparent, '-filter', 'Lanczos', '-resize', '440x440', ')',
  '-gravity', 'NorthWest', '-geometry', '+75+100', '-compose', 'Over', '-composite',
  '-font', path.join(root, 'src/assets/fonts/montserrat-v15-latin-700.ttf'),
  '-pointsize', '160', '-fill', '#1A202C', '-annotate', '+540+165', 'Nault',
  '-font', path.join(root, 'src/assets/fonts/montserrat-v15-latin-500.ttf'),
  '-pointsize', '86', '-fill', '#475569', '-annotate', '+548+340', 'by Twister',
  '-alpha', 'off', '-strip', '-define', 'png:color-type=2', '-define', 'png:bit-depth=8',
  dest('src/assets/img/nault-twister-v2-preview.png'));
fs.copyFileSync(path.join(root, 'src/assets/img/nault-twister-v2-preview.png'), dest('src/assets/img/preview.png'));
console.log('Generated Nault by Twister icons, link preview and traced SVG variants.');
