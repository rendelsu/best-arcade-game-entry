// Lumen Moth — an original arcade game.
// You are a moth carrying the last lantern of the night garden. Gather drifting
// light orbs to keep the lantern bright, dodge the void shards that hunt the
// light, and survive wave after wave. Keyboard moves the moth, the mouse aims
// the lantern beam, and a click (or Space) spends a dash. Score sits at the
// top, lives and credits in the corners, the wave number under the score, and
// the game over screen shows the final score. All art is drawn with canvas
// shapes and all sound is synthesized with WebAudio — no assets, no network.
(function () {
  'use strict';
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height;

  // --- deterministic random (seeded, so screenshots reproduce) ---
  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '7', 10) || 7;
  var rngState = seed >>> 0;
  function rand() {
    rngState ^= rngState << 13; rngState >>>= 0;
    rngState ^= rngState >> 17;
    rngState ^= rngState << 5; rngState >>>= 0;
    return rngState / 4294967296;
  }
  function rr(a, b) { return a + rand() * (b - a); }

  // --- audio: tiny synthesized blips, created on first input ---
  var audio = null;
  function beep(freq, dur, type, gain) {
    if (!audio) return;
    try {
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(gain || 0.05, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* sound is decoration */ }
  }
  function ensureAudio() {
    if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; } }
    if (audio && audio.state === 'suspended') audio.resume();
  }

  // --- game state ---
  var state = 'title'; // title | play | over
  var paused = false;
  var score = 0, lives = 3, credits = 1, wave = 1, combo = 0, comboTimer = 0;
  var waveOrbs = 0, waveGoal = 6, bannerTimer = 0, shake = 0;
  var player = { x: W / 2, y: H / 2, vx: 0, vy: 0, r: 13, invuln: 0, dashCd: 0, wing: 0 };
  var mouse = { x: W / 2 + 120, y: H / 2, down: false };
  var keys = {};
  var orbs = [], shards = [], sparks = [], stars = [];
  var i;
  for (i = 0; i < 90; i++) stars.push({ x: rr(0, W), y: rr(0, H), s: rr(0.6, 2.2), tw: rr(0, 6.28) });

  function spawnOrb() {
    orbs.push({ x: rr(30, W - 30), y: rr(70, H - 30), r: 8, pulse: rr(0, 6.28), vx: rr(-14, 14), vy: rr(-10, 10) });
  }
  function spawnShard() {
    var edge = Math.floor(rand() * 4), x, y;
    if (edge === 0) { x = rr(0, W); y = -16; } else if (edge === 1) { x = W + 16; y = rr(0, H); }
    else if (edge === 2) { x = rr(0, W); y = H + 16; } else { x = -16; y = rr(0, H); }
    var pace = Math.min(118, rr(46, 76) + Math.max(0, wave - 1) * 8);
    shards.push({ x: x, y: y, r: rr(10, 17), rot: rr(0, 6.28), vr: rr(-2, 2), speed: pace });
  }
  function startWave(n) {
    wave = n; waveOrbs = 0; waveGoal = 5 + n;
    orbs = []; shards = [];
    var k;
    for (k = 0; k < 4; k++) spawnOrb();
    for (k = 0; k < 2 + n; k++) spawnShard();
    bannerTimer = 1.6;
  }
  function resetGame() {
    score = 0; lives = 3; credits = 1; combo = 0; comboTimer = 0; shake = 0;
    player.x = W / 2; player.y = H / 2; player.vx = 0; player.vy = 0; player.invuln = 0; player.dashCd = 0;
    sparks = [];
    startWave(1);
    state = 'play'; paused = false;
  }
  function burst(x, y, color, n) {
    for (var k = 0; k < n; k++) {
      var a = rr(0, 6.28), sp = rr(30, 190);
      sparks.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rr(0.3, 0.8), color: color });
    }
  }

  // --- input ---
  window.addEventListener('keydown', function (e) {
    keys[e.key.toLowerCase()] = true; ensureAudio();
    if (e.key === ' ' || e.key.indexOf('Arrow') === 0) e.preventDefault();
    if (state === 'title' && (e.key === 'Enter' || e.key === ' ')) resetGame();
    else if (state === 'over' && (e.key === 'Enter' || e.key === ' ')) { if (credits > 0) { credits--; resetGame(); } }
    else if (state === 'play' && (e.key === 'p' || e.key === 'P')) paused = !paused;
    else if (state === 'play' && e.key === ' ') dash();
  });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
  function toGame(ev) {
    var rect = canvas.getBoundingClientRect();
    mouse.x = (ev.clientX - rect.left) * (W / rect.width);
    mouse.y = (ev.clientY - rect.top) * (H / rect.height);
  }
  canvas.addEventListener('mousemove', toGame);
  canvas.addEventListener('mousedown', function (ev) {
    toGame(ev); ensureAudio(); mouse.down = true;
    if (state === 'title') resetGame();
    else if (state === 'over') { if (credits > 0) { credits--; resetGame(); } }
    else if (state === 'play' && !paused) dash();
  });
  window.addEventListener('mouseup', function () { mouse.down = false; });

  function dash() {
    if (player.dashCd > 0) return;
    var dx = mouse.x - player.x, dy = mouse.y - player.y;
    var d = Math.hypot(dx, dy) || 1;
    player.vx += (dx / d) * 420; player.vy += (dy / d) * 420;
    player.dashCd = 1.1; player.invuln = Math.max(player.invuln, 0.35);
    burst(player.x, player.y, '#ffd98a', 8);
    beep(520, 0.12, 'triangle', 0.04);
  }

  // --- update ---
  function update(dt) {
    var k;
    for (k = 0; k < stars.length; k++) stars[k].tw += dt * 2;
    if (bannerTimer > 0) bannerTimer -= dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 26);
    for (k = sparks.length - 1; k >= 0; k--) {
      var s = sparks[k];
      s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.92; s.vy *= 0.92; s.life -= dt;
      if (s.life <= 0) sparks.splice(k, 1);
    }
    if (state !== 'play' || paused) return;

    var ax = 0, ay = 0;
    if (keys['arrowleft'] || keys['a']) ax -= 1;
    if (keys['arrowright'] || keys['d']) ax += 1;
    if (keys['arrowup'] || keys['w']) ay -= 1;
    if (keys['arrowdown'] || keys['s']) ay += 1;
    player.vx += ax * 900 * dt; player.vy += ay * 900 * dt;
    player.vx *= Math.pow(0.0018, dt); player.vy *= Math.pow(0.0018, dt);
    player.x += player.vx * dt; player.y += player.vy * dt;
    player.x = Math.max(16, Math.min(W - 16, player.x));
    player.y = Math.max(56, Math.min(H - 16, player.y));
    player.wing += dt * 26;
    if (player.invuln > 0) player.invuln -= dt;
    if (player.dashCd > 0) player.dashCd -= dt;
    if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) combo = 0; }

    for (k = orbs.length - 1; k >= 0; k--) {
      var o = orbs[k];
      o.pulse += dt * 4; o.x += o.vx * dt; o.y += o.vy * dt;
      if (o.x < 20 || o.x > W - 20) o.vx *= -1;
      if (o.y < 64 || o.y > H - 20) o.vy *= -1;
      // the lantern beam gently pulls orbs it touches
      var bx = mouse.x - player.x, by = mouse.y - player.y;
      var bl = Math.hypot(bx, by) || 1;
      var px = o.x - player.x, py = o.y - player.y;
      var along = (px * bx + py * by) / bl;
      var perp = Math.abs(px * by - py * bx) / bl;
      if (along > 0 && along < 230 && perp < 46) { o.x -= px * dt * 1.6; o.y -= py * dt * 1.6; }
      if (Math.hypot(px, py) < player.r + o.r + 4) {
        orbs.splice(k, 1);
        combo++; comboTimer = 3;
        var pts = 50 * Math.min(combo, 8);
        score += pts; waveOrbs++;
        burst(o.x, o.y, '#ffe9a8', 12);
        beep(660 + Math.min(combo, 8) * 40, 0.09, 'sine', 0.05);
        if (waveOrbs >= waveGoal) {
          score += 250 * wave;
          beep(440, 0.16, 'triangle', 0.06); beep(880, 0.2, 'triangle', 0.05);
          startWave(wave + 1);
        } else spawnOrb();
      }
    }
    for (k = shards.length - 1; k >= 0; k--) {
      var sh = shards[k];
      var dx = player.x - sh.x, dy = player.y - sh.y;
      var d = Math.hypot(dx, dy) || 1;
      sh.x += (dx / d) * sh.speed * dt; sh.y += (dy / d) * sh.speed * dt;
      sh.rot += sh.vr * dt;
      if (d < player.r + sh.r - 3 && player.invuln <= 0) {
        shards.splice(k, 1);
        lives--; combo = 0; shake = 9; player.invuln = 1.4;
        burst(player.x, player.y, '#ff7a8a', 22);
        beep(140, 0.25, 'sawtooth', 0.06);
        if (lives <= 0) { state = 'over'; burst(player.x, player.y, '#ffd98a', 40); }
        else spawnShard();
      }
    }
    var pressure = Math.min(0.85, 0.32 + wave * 0.06);
    if (shards.length < 2 + wave && rand() < dt * pressure) spawnShard();
  }

  // --- drawing ---
  function drawMoth(x, y, scale, alpha) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(scale, scale); ctx.globalAlpha = alpha;
    var flap = Math.sin(player.wing) * 0.55;
    ctx.fillStyle = 'rgba(196, 214, 255, 0.85)';
    ctx.beginPath(); ctx.ellipse(-13, -4 - flap * 5, 13, 6, -0.5 - flap, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, -4 - flap * 5, 13, 6, 0.5 + flap, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#f4e8c8';
    ctx.beginPath(); ctx.ellipse(0, 0, 6, 10, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#2a2f4a';
    ctx.beginPath(); ctx.arc(-2.4, -6, 1.5, 0, 6.29); ctx.arc(2.4, -6, 1.5, 0, 6.29); ctx.fill();
    // lantern under the moth
    var glow = ctx.createRadialGradient(0, 12, 1, 0, 12, 26);
    glow.addColorStop(0, 'rgba(255, 214, 120, 0.95)');
    glow.addColorStop(1, 'rgba(255, 214, 120, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 12, 26, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#ffcf6e';
    ctx.fillRect(-3, 9, 6, 7);
    ctx.restore();
  }
  function drawShard(sh) {
    ctx.save();
    ctx.translate(sh.x, sh.y); ctx.rotate(sh.rot);
    ctx.fillStyle = '#3d1458';
    ctx.strokeStyle = '#b07fe8'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    var pts = 5;
    for (var k = 0; k < pts; k++) {
      var a = (k / pts) * 6.283;
      var rad = sh.r * (k % 2 === 0 ? 1 : 0.55);
      if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e6c8ff';
    ctx.beginPath(); ctx.arc(0, 0, 2.4, 0, 6.29); ctx.fill();
    ctx.restore();
  }
  function drawHUD() {
    ctx.fillStyle = 'rgba(6, 10, 32, 0.72)';
    ctx.fillRect(0, 0, W, 46);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 24px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText('SCORE ' + score, W / 2, 30);
    ctx.font = 'bold 13px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = '#9db4e8';
    ctx.fillText('WAVE ' + wave + '   ·   ORBS ' + waveOrbs + '/' + waveGoal + (combo > 1 ? '   ·   COMBO x' + Math.min(combo, 8) : ''), W / 2, 62);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd9de';
    ctx.font = 'bold 15px "Trebuchet MS", Verdana, sans-serif';
    var hearts = '';
    for (var k = 0; k < Math.max(lives, 0); k++) hearts += '♥ ';
    ctx.fillText('LIVES ' + hearts, 14, 30);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#b8f0d0';
    ctx.fillText('CREDITS ' + credits, W - 14, 30);
    ctx.textAlign = 'left';
    if (player.dashCd > 0) {
      ctx.fillStyle = 'rgba(157,180,232,0.5)';
      ctx.fillRect(14, H - 14, 90 * (1 - player.dashCd / 1.1), 5);
    } else {
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(14, H - 14, 90, 5);
    }
  }
  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate(rr(-shake, shake), rr(-shake, shake));
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0a1030'); bg.addColorStop(1, '#131a45');
    ctx.fillStyle = bg; ctx.fillRect(-12, -12, W + 24, H + 24);
    var k;
    for (k = 0; k < stars.length; k++) {
      var st = stars[k];
      ctx.globalAlpha = 0.35 + 0.3 * Math.sin(st.tw);
      ctx.fillStyle = '#cfe0ff';
      ctx.beginPath(); ctx.arc(st.x, st.y, st.s, 0, 6.29); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // lantern beam toward the mouse
    if (state === 'play') {
      var bx = mouse.x - player.x, by = mouse.y - player.y;
      var bl = Math.hypot(bx, by) || 1;
      var ex = player.x + (bx / bl) * 230, ey = player.y + (by / bl) * 230;
      var beam = ctx.createLinearGradient(player.x, player.y, ex, ey);
      beam.addColorStop(0, 'rgba(255, 220, 140, 0.30)');
      beam.addColorStop(1, 'rgba(255, 220, 140, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(player.x, player.y);
      ctx.lineTo(ex - (by / bl) * 46, ey + (bx / bl) * 46);
      ctx.lineTo(ex + (by / bl) * 46, ey - (bx / bl) * 46);
      ctx.closePath(); ctx.fill();
    }
    for (k = 0; k < orbs.length; k++) {
      var o = orbs[k];
      var pr = o.r + Math.sin(o.pulse) * 1.6;
      var g = ctx.createRadialGradient(o.x, o.y, 1, o.x, o.y, pr * 2.6);
      g.addColorStop(0, 'rgba(255, 240, 190, 1)');
      g.addColorStop(0.4, 'rgba(255, 214, 120, 0.75)');
      g.addColorStop(1, 'rgba(255, 214, 120, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(o.x, o.y, pr * 2.6, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath(); ctx.arc(o.x, o.y, pr * 0.55, 0, 6.29); ctx.fill();
    }
    for (k = 0; k < shards.length; k++) drawShard(shards[k]);
    for (k = 0; k < sparks.length; k++) {
      var s = sparks[k];
      ctx.globalAlpha = Math.max(0, s.life * 1.6);
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
    if (state !== 'over') {
      var alpha = player.invuln > 0 && state === 'play' ? (Math.sin(player.wing * 3) > 0 ? 0.45 : 0.95) : 1;
      drawMoth(player.x, player.y, 1, alpha);
    }
    drawHUD();
    if (bannerTimer > 0 && state === 'play') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe9a8';
      ctx.font = 'bold 40px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('WAVE ' + wave, W / 2, H / 2 - 40);
    }
    if (paused && state === 'play') {
      ctx.fillStyle = 'rgba(4, 6, 20, 0.6)'; ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('PAUSED', W / 2, H / 2);
    }
    if (state === 'title') {
      ctx.fillStyle = 'rgba(4, 6, 20, 0.55)'; ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe9a8';
      ctx.font = 'bold 56px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('LUMEN MOTH', W / 2, 190);
      ctx.font = '17px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillStyle = '#cfe0ff';
      ctx.fillText('Gather the light orbs. Dodge the void shards. Keep the lantern alive.', W / 2, 232);
      ctx.fillText('WASD / arrows move · mouse aims the lantern · click or Space dashes', W / 2, 262);
      ctx.fillStyle = '#ffd98a';
      ctx.font = 'bold 20px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('Click or press Enter to start', W / 2, 320);
      drawMoth(W / 2, 390, 1.6, 1);
    }
    if (state === 'over') {
      ctx.fillStyle = 'rgba(10, 4, 24, 0.72)'; ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff8fa0';
      ctx.font = 'bold 52px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('GAME OVER', W / 2, 210);
      ctx.fillStyle = '#ffe9a8';
      ctx.font = 'bold 30px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('FINAL SCORE ' + score, W / 2, 268);
      ctx.font = '17px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillStyle = '#cfe0ff';
      ctx.fillText('You reached wave ' + wave + '. Credits left: ' + credits, W / 2, 304);
      ctx.fillStyle = '#ffd98a';
      ctx.font = 'bold 19px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText(credits > 0 ? 'Click or press Enter to spend a credit and fly again' : 'No credits left — reload to play again', W / 2, 348);
    }
    ctx.restore();
  }

  // --- screenshot states (?shot=start|play|end&seed=N) ---
  var shot = params.get('shot');
  if (shot === 'play') {
    resetGame();
    score = 1850; waveOrbs = 3; combo = 4; comboTimer = 3;
    player.x = W * 0.42; player.y = H * 0.55;
    mouse.x = W * 0.68; mouse.y = H * 0.38;
    bannerTimer = 0;
    burst(player.x + 60, player.y - 30, '#ffe9a8', 14);
    for (i = 0; i < 40; i++) update(1 / 60);
  } else if (shot === 'end') {
    resetGame();
    score = 4200; wave = 4; lives = 0; credits = 1;
    state = 'over';
  } else {
    startWave(1);
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
