import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || path.join(here, 'output');

function ensureOutputFolder() {
  fs.mkdirSync(outDir, { recursive: true, mode: 0o755 });
  try { fs.chmodSync(outDir, 0o755); } catch (err) { /* folder mode is best-effort on odd filesystems */ }
}

function copyTree(fromDir, toDir) {
  fs.mkdirSync(toDir, { recursive: true, mode: 0o755 });
  for (const name of fs.readdirSync(fromDir)) {
    const from = path.join(fromDir, name);
    const to = path.join(toDir, name);
    const stat = fs.statSync(from);
    if (stat.isDirectory()) copyTree(from, to);
    else if (stat.isFile()) fs.copyFileSync(from, to);
  }
}

function listFiles(root, prefix) {
  const found = [];
  for (const name of fs.readdirSync(root).sort()) {
    const full = path.join(root, name);
    const rel = prefix ? prefix + '/' + name : name;
    if (fs.statSync(full).isDirectory()) found.push(...listFiles(full, rel));
    else found.push(rel);
  }
  return found;
}

ensureOutputFolder();
copyTree(path.join(here, 'game'), path.join(outDir, 'game'));
copyTree(path.join(here, 'screenshots'), path.join(outDir, 'screenshots'));

const shots = listFiles(path.join(here, 'screenshots'), 'screenshots');
const dossier = {
  name: 'Lumen Moth',
  title: 'Lumen Moth',
  slug: 'best-arcade-game-20261201-2000',
  description: 'Guide a lantern moth through a night garden, gather drifting light orbs, dodge hunting void shards, and clear wave after wave.',
  tagline: 'Keep the last lantern lit.',
  entrypoint: 'game/index.html',
  controls: {
    move: 'WASD or arrow keys',
    aim: 'Mouse aims the lantern beam',
    dash: 'Click or Space',
    pause: 'P'
  },
  controlList: ['WASD or arrow keys to move', 'Mouse to aim the lantern beam', 'Click or Space to dash', 'P to pause'],
  features: [
    'Score shown at the top of the screen',
    'Lives and credits shown in the corners',
    'Wave number shown under the score',
    'Game over screen shows the final score',
    'Canvas-drawn art and synthesized WebAudio sound',
    'No network assets'
  ],
  screenshots: shots,
  files: ['game/index.html', 'game/src/main.js', ...shots]
};

fs.writeFileSync(path.join(outDir, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');
console.log('Lumen Moth dossier written to ' + outDir);
