/* Amber Pyrometer — 2D HTML5 Canvas Adventure Game */
(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // Offscreen lighting canvas for dynamic warm glow / darkness mask
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = canvas.width;
  lightCanvas.height = canvas.height;
  const lctx = lightCanvas.getContext('2d');

  // UI elements
  const hud = document.getElementById('hud');
  const controlsHint = document.getElementById('controls-hint');
  const startOverlay = document.getElementById('start-overlay');
  const messageOverlay = document.getElementById('message-overlay');
  const startBtn = document.getElementById('start-btn');
  const msgBtn = document.getElementById('msg-btn');
  const msgTitle = document.getElementById('msg-title');
  const msgBody = document.getElementById('msg-body');
  const msgStats = document.getElementById('msg-stats');
  const muteBtn = document.getElementById('mute-btn');
  const tempReadout = document.getElementById('temp-readout');
  const pyroBarFill = document.getElementById('pyro-bar-fill');
  const pulseBarFill = document.getElementById('pulse-bar-fill');
  const levelTitleEl = document.getElementById('level-title');
  const brazierCountEl = document.getElementById('brazier-count');
  const shardCountEl = document.getElementById('shard-count');

  const TILE = 48;
  const COLS = 20; // 20 * 48 = 960
  const ROWS = 13; // 13 * 48 = 624 (slight vertical margin)
  const OFFSET_Y = 8;

  // --- Web Audio Procedural Synth ---
  const audio = {
    ctx: null,
    muted: false,
    init() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },
    tone(freq, endFreq, dur, type = 'sine', vol = 0.08) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
      }
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur);
    },
    pulse() {
      this.tone(180, 520, 0.22, 'triangle', 0.11);
      this.tone(90, 40, 0.3, 'sine', 0.09);
    },
    ignite() {
      this.tone(240, 680, 0.35, 'sawtooth', 0.05);
      this.tone(480, 960, 0.45, 'triangle', 0.07);
    },
    shard() {
      this.tone(660, 990, 0.18, 'sine', 0.07);
      setTimeout(() => this.tone(990, 1320, 0.22, 'sine', 0.05), 55);
    },
    hurt() {
      this.tone(160, 55, 0.28, 'sawtooth', 0.08);
    },
    gateOpen() {
      [261.6, 329.6, 392.0, 523.2].forEach((f, i) => {
        setTimeout(() => this.tone(f, f * 1.02, 0.55, 'triangle', 0.07), i * 80);
      });
    },
    dash() {
      this.tone(280, 120, 0.12, 'sine', 0.06);
    }
  };

  // --- Level Definitions ---
  // Legend: '#' wall, '.' floor, 'P' player spawn, 'B' brazier, 'S' amber shard, 'W' wraith, 'E' exit gate
  const LEVELS = [
    {
      name: 'I · The Sunken Atrium',
      ambientDarkness: 0.84,
      heatDrain: 2.3,
      map: [
        '####################',
        '#P..#....S.....#..E#',
        '#...#..####....#...#',
        '#..B......#....B...#',
        '#....##...#..###...#',
        '#....#..W.#........#',
        '#..S.#....####..##.#',
        '#....#.............#',
        '###..###..B..###...#',
        '#.........#....#..S#',
        '#..W......#....#...#',
        '#.....S...#........#',
        '####################'
      ]
    },
    {
      name: 'II · The Frost Gallery',
      ambientDarkness: 0.89,
      heatDrain: 3.1,
      map: [
        '####################',
        '#P...#...S...#...B.#',
        '#.##.#..###..#.###.#',
        '#.#B.#....W..#.....#',
        '#.#..###..#..####..#',
        '#....#S...#..S..#..#',
        '####.#..#####...#.E#',
        '#....#..W...#...#..#',
        '#.B..####...#...##.#',
        '#.#.........#..W...#',
        '#.#..####...####...#',
        '#..S.#......B...S..#',
        '####################'
      ]
    },
    {
      name: 'III · The Furnace Sanctum',
      ambientDarkness: 0.92,
      heatDrain: 3.7,
      map: [
        '####################',
        '#B...#...W...#...B.#',
        '#.##.#..###..#.###.#',
        '#....#..S.S..#.....#',
        '###.##..#P#..##.###',
        '#S..W...#.#...W..S.#',
        '#..###..#.#..###...#',
        '#..B.#..#.#..#.B...#',
        '#....#..#.#..#.....#',
        '#.####..###..####..#',
        '#..S...W...W...S...#',
        '#.......#E#....B...#',
        '####################'
      ]
    }
  ];

  // --- Game State ---
  let state = 'start'; // start | playing | level_clear | game_over | victory
  let levelIndex = 0;
  let totalShards = 0;
  let time = 0;
  let shake = 0;

  let grid = [];
  let braziers = [];
  let shards = [];
  let wraiths = [];
  let particles = [];
  let pulses = [];
  let exitGate = { x: 0, y: 0, open: false };

  const player = {
    x: 96,
    y: 96,
    r: 13,
    vx: 0,
    vy: 0,
    speed: 205,
    heat: 92,
    maxHeat: 100,
    pulseCooldown: 0,
    pulseMaxCooldown: 1.0,
    dashCooldown: 0,
    dashTimer: 0,
    facingX: 1,
    facingY: 0,
    invuln: 0
  };

  // --- Input ---
  const keys = new Set();
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      e.preventDefault();
    }
    if (state === 'playing') {
      if (k === ' ') triggerPulse();
      if (k === 'shift') triggerDash();
      if (k === 'r') loadLevel(levelIndex, false);
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  canvas.addEventListener('mousedown', () => {
    if (state === 'playing') triggerPulse();
  });

  muteBtn.addEventListener('click', () => {
    audio.muted = !audio.muted;
    muteBtn.textContent = audio.muted ? '✕' : '♪';
  });

  startBtn.addEventListener('click', () => {
    audio.init();
    totalShards = 0;
    levelIndex = 0;
    startOverlay.classList.add('hidden');
    hud.classList.remove('hidden');
    controlsHint.classList.remove('hidden');
    loadLevel(0, false);
    state = 'playing';
  });

  msgBtn.addEventListener('click', () => {
    audio.init();
    messageOverlay.classList.add('hidden');
    if (state === 'level_clear') {
      levelIndex++;
      loadLevel(levelIndex, true);
      state = 'playing';
    } else if (state === 'game_over') {
      loadLevel(levelIndex, false);
      state = 'playing';
    } else if (state === 'victory') {
      totalShards = 0;
      levelIndex = 0;
      loadLevel(0, false);
      state = 'playing';
    }
  });

  // --- Helpers ---
  function tileCenter(c, r) {
    return { x: c * TILE + TILE / 2, y: OFFSET_Y + r * TILE + TILE / 2 };
  }

  function isWall(c, r) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return true;
    return grid[r][c] === '#';
  }

  function spawnParticles(x, y, count, color, speed = 80, life = 0.6, size = 2.5) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.3 + Math.random() * 0.7) * speed;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 10,
        life: life * (0.6 + Math.random() * 0.6),
        maxLife: life,
        color,
        size: size * (0.6 + Math.random() * 0.8)
      });
    }
  }

  // --- Load Level ---
  function loadLevel(idx, keepShards) {
    const def = LEVELS[idx];
    // Normalize each row to COLS length just in case
    grid = def.map.map((row) => row.padEnd(COLS, '#').slice(0, COLS).split(''));
    braziers = [];
    shards = [];
    wraiths = [];
    particles = [];
    pulses = [];
    exitGate = { x: 0, y: 0, open: false };

    if (!keepShards) {
      player.heat = 95;
    } else {
      player.heat = Math.min(player.maxHeat, Math.max(player.heat, 80));
    }
    player.pulseCooldown = 0;
    player.dashCooldown = 0;
    player.dashTimer = 0;
    player.invuln = 0;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const ch = grid[r][c];
        const pos = tileCenter(c, r);
        if (ch === 'P') {
          player.x = pos.x;
          player.y = pos.y;
          grid[r][c] = '.';
        } else if (ch === 'B') {
          braziers.push({ x: pos.x, y: pos.y, lit: false, flicker: Math.random() * 10 });
          grid[r][c] = '.';
        } else if (ch === 'S') {
          shards.push({ x: pos.x, y: pos.y, taken: false, phase: Math.random() * Math.PI * 2 });
          grid[r][c] = '.';
        } else if (ch === 'W') {
          const dir = Math.random() * Math.PI * 2;
          wraiths.push({
            x: pos.x, y: pos.y,
            homeX: pos.x, homeY: pos.y,
            vx: Math.cos(dir) * 52,
            vy: Math.sin(dir) * 52,
            r: 14,
            stun: 0,
            phase: Math.random() * Math.PI * 2
          });
          grid[r][c] = '.';
        } else if (ch === 'E') {
          exitGate = { x: pos.x, y: pos.y, open: false };
          grid[r][c] = '.';
        }
      }
    }

    levelTitleEl.textContent = def.name;
    updateHUD();
  }

  function triggerPulse() {
    if (player.pulseCooldown > 0 || player.heat <= 6) return;
    player.pulseCooldown = player.pulseMaxCooldown;
    player.heat = Math.max(2, player.heat - 5);
    shake = Math.max(shake, 6);
    audio.pulse();

    const maxR = 155;
    pulses.push({ x: player.x, y: player.y, r: 10, maxR, life: 0.42, maxLife: 0.42 });
    spawnParticles(player.x, player.y, 18, '#ffd36e', 140, 0.55, 2.8);

    // Ignite nearby braziers
    let newlyLit = 0;
    for (const b of braziers) {
      if (!b.lit && Math.hypot(b.x - player.x, b.y - player.y) <= maxR) {
        igniteBrazier(b);
        newlyLit++;
      }
    }

    // Stun & push nearby wraiths
    for (const w of wraiths) {
      const dx = w.x - player.x;
      const dy = w.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= maxR) {
        w.stun = 3.2;
        const nx = dist > 0.01 ? dx / dist : 1;
        const ny = dist > 0.01 ? dy / dist : 0;
        w.vx = nx * 165;
        w.vy = ny * 165;
        spawnParticles(w.x, w.y, 12, '#6fd3ff', 100, 0.5, 2.5);
      }
    }

    if (newlyLit > 0) updateHUD();
  }

  function triggerDash() {
    if (player.dashCooldown > 0) return;
    player.dashCooldown = 0.9;
    player.dashTimer = 0.16;
    audio.dash();
    spawnParticles(player.x, player.y, 8, '#f5a623', 60, 0.35, 2);
  }

  function igniteBrazier(b) {
    b.lit = true;
    player.heat = Math.min(player.maxHeat, player.heat + 22);
    shake = Math.max(shake, 4);
    audio.ignite();
    spawnParticles(b.x, b.y, 26, '#ffb938', 120, 0.75, 3.2);
    spawnParticles(b.x, b.y, 12, '#e05a2b', 70, 0.6, 2.6);

    if (braziers.every((br) => br.lit) && !exitGate.open) {
      exitGate.open = true;
      audio.gateOpen();
      spawnParticles(exitGate.x, exitGate.y, 32, '#ffd36e', 130, 0.9, 3);
    }
  }

  // --- Collision resolution (circle vs tile grid) ---
  function moveWithCollisions(ent, dx, dy) {
    // X axis
    ent.x += dx;
    const minC = Math.floor((ent.x - ent.r) / TILE);
    const maxC = Math.floor((ent.x + ent.r) / TILE);
    const minR = Math.floor((ent.y - OFFSET_Y - ent.r) / TILE);
    const maxR = Math.floor((ent.y - OFFSET_Y + ent.r) / TILE);
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (isWall(c, r)) {
          if (dx > 0) ent.x = c * TILE - ent.r - 0.01;
          else if (dx < 0) ent.x = (c + 1) * TILE + ent.r + 0.01;
          ent.vx *= -0.5;
        }
      }
    }

    // Y axis
    ent.y += dy;
    const minC2 = Math.floor((ent.x - ent.r) / TILE);
    const maxC2 = Math.floor((ent.x + ent.r) / TILE);
    const minR2 = Math.floor((ent.y - OFFSET_Y - ent.r) / TILE);
    const maxR2 = Math.floor((ent.y - OFFSET_Y + ent.r) / TILE);
    for (let r = minR2; r <= maxR2; r++) {
      for (let c = minC2; c <= maxC2; c++) {
        if (isWall(c, r)) {
          if (dy > 0) ent.y = OFFSET_Y + r * TILE - ent.r - 0.01;
          else if (dy < 0) ent.y = OFFSET_Y + (r + 1) * TILE + ent.r + 0.01;
          ent.vy *= -0.5;
        }
      }
    }
  }

  // --- Update Loop ---
  function update(dt) {
    time += dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 18);

    if (state !== 'playing') return;

    const def = LEVELS[levelIndex];

    // Cooldowns
    if (player.pulseCooldown > 0) player.pulseCooldown = Math.max(0, player.pulseCooldown - dt);
    if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    if (player.dashTimer > 0) player.dashTimer = Math.max(0, player.dashTimer - dt);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);

    // Input direction
    let ix = 0, iy = 0;
    if (keys.has('w') || keys.has('arrowup')) iy -= 1;
    if (keys.has('s') || keys.has('arrowdown')) iy += 1;
    if (keys.has('a') || keys.has('arrowleft')) ix -= 1;
    if (keys.has('d') || keys.has('arrowright')) ix += 1;
    const len = Math.hypot(ix, iy);
    if (len > 0) {
      ix /= len; iy /= len;
      player.facingX = ix;
      player.facingY = iy;
    }

    const spd = player.dashTimer > 0 ? player.speed * 2.35 : player.speed;
    player.vx = ix * spd;
    player.vy = iy * spd;
    moveWithCollisions(player, player.vx * dt, player.vy * dt);

    if (len > 0 && Math.random() < 0.35) {
      particles.push({
        x: player.x + (Math.random() - 0.5) * 6,
        y: player.y + 6,
        vx: (Math.random() - 0.5) * 14,
        vy: -14 - Math.random() * 14,
        life: 0.35,
        maxLife: 0.35,
        color: '#f5a623',
        size: 1.8
      });
    }

    // Heat / Brazier interaction
    let nearLitBrazier = false;
    for (const b of braziers) {
      const d = Math.hypot(b.x - player.x, b.y - player.y);
      if (!b.lit && d < 34) {
        igniteBrazier(b);
      }
      if (b.lit) {
        if (d < 85) nearLitBrazier = true;
        if (Math.random() < 0.25) {
          particles.push({
            x: b.x + (Math.random() - 0.5) * 10,
            y: b.y - 4,
            vx: (Math.random() - 0.5) * 16,
            vy: -25 - Math.random() * 35,
            life: 0.65,
            maxLife: 0.65,
            color: Math.random() < 0.5 ? '#ffd36e' : '#e05a2b',
            size: 2.2
          });
        }
      }
    }

    if (nearLitBrazier) {
      player.heat = Math.min(player.maxHeat, player.heat + 16 * dt);
    } else {
      player.heat = Math.max(0, player.heat - def.heatDrain * dt);
    }

    // Shards
    for (const s of shards) {
      if (!s.taken && Math.hypot(s.x - player.x, s.y - player.y) < 24) {
        s.taken = true;
        totalShards++;
        player.heat = Math.min(player.maxHeat, player.heat + 14);
        audio.shard();
        spawnParticles(s.x, s.y, 14, '#ffe291', 90, 0.5, 2.4);
      }
    }

    // Wraiths
    for (const w of wraiths) {
      if (w.stun > 0) {
        w.stun = Math.max(0, w.stun - dt);
        w.vx *= Math.pow(0.08, dt);
        w.vy *= Math.pow(0.08, dt);
        moveWithCollisions(w, w.vx * dt, w.vy * dt);
      } else {
        const dx = player.x - w.x;
        const dy = player.y - w.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 175 && dist > 1) {
          // Chase player slowly
          const chase = 72;
          w.vx += (dx / dist * chase - w.vx) * 3 * dt;
          w.vy += (dy / dist * chase - w.vy) * 3 * dt;
        } else {
          // Gentle patrol drift
          w.vx += Math.cos(time * 0.7 + w.phase) * 28 * dt;
          w.vy += Math.sin(time * 0.9 + w.phase) * 28 * dt;
          const sp = Math.hypot(w.vx, w.vy);
          if (sp > 58) {
            w.vx = (w.vx / sp) * 58;
            w.vy = (w.vy / sp) * 58;
          }
        }
        moveWithCollisions(w, w.vx * dt, w.vy * dt);

        if (dist < player.r + w.r - 2 && player.invuln <= 0) {
          player.heat = Math.max(0, player.heat - 18);
          player.invuln = 1.0;
          shake = Math.max(shake, 8);
          audio.hurt();
          spawnParticles(player.x, player.y, 16, '#6fd3ff', 110, 0.55, 2.5);
        }
      }
    }

    // Exit Gate
    if (exitGate.open && Math.hypot(exitGate.x - player.x, exitGate.y - player.y) < 28) {
      if (levelIndex < LEVELS.length - 1) {
        state = 'level_clear';
        showOverlay(
          'CHAMBER CLEARED',
          `The heat holds steady. Descend deeper into ${LEVELS[levelIndex + 1].name}.`,
          `<span>Shards: ${totalShards}</span><span>Temp: ${Math.round(player.heat)}°C</span>`,
          'DESCEND'
        );
      } else {
        state = 'victory';
        showOverlay(
          'THE SANCTUM REIGNITED',
          'Every ancient brazier burns once more. The ruins yield their amber light.',
          `<span>Total Shards: ${totalShards}</span><span>Final Temp: ${Math.round(player.heat)}°C</span>`,
          'PLAY AGAIN'
        );
      }
    }

    // Freeze / Game Over
    if (player.heat <= 0) {
      state = 'game_over';
      showOverlay(
        'FLAME EXTINGUISHED',
        'The cold of the sunken ruins claimed your pyrometer.',
        `<span>Chamber: ${levelIndex + 1}/${LEVELS.length}</span><span>Shards: ${totalShards}</span>`,
        'RETRY CHAMBER'
      );
    }

    // Pulses
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      p.life -= dt;
      p.r = p.maxR * (1 - p.life / p.maxLife);
      if (p.life <= 0) pulses.splice(i, 1);
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    updateHUD();
  }

  function showOverlay(title, body, statsHtml, btnText) {
    msgTitle.textContent = title;
    msgBody.textContent = body;
    msgStats.innerHTML = statsHtml;
    msgBtn.textContent = btnText;
    messageOverlay.classList.remove('hidden');
  }

  function updateHUD() {
    const t = Math.round(player.heat);
    tempReadout.textContent = `${t}°C`;
    pyroBarFill.style.width = `${(player.heat / player.maxHeat) * 100}%`;
    const pulsePct = 1 - player.pulseCooldown / player.pulseMaxCooldown;
    pulseBarFill.style.width = `${pulsePct * 100}%`;
    const lit = braziers.filter((b) => b.lit).length;
    brazierCountEl.textContent = `${lit}/${braziers.length}`;
    shardCountEl.textContent = `${totalShards}`;
  }

  // --- Rendering ---
  function render() {
    ctx.save();
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    // Base fill
    ctx.fillStyle = '#0e0b09';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw floor & walls
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * TILE;
        const y = OFFSET_Y + r * TILE;
        if (grid[r][c] === '#') {
          // Carved basalt wall
          ctx.fillStyle = '#221c18';
          ctx.fillRect(x, y, TILE, TILE);
          ctx.fillStyle = '#2e2620';
          ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 10);
          ctx.strokeStyle = 'rgba(0,0,0,0.45)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
          // subtle brass trim on bottom edge
          ctx.fillStyle = 'rgba(217, 155, 67, 0.12)';
          ctx.fillRect(x, y + TILE - 3, TILE, 2);
        } else {
          // Stone tile floor
          const alt = (r + c) % 2 === 0;
          ctx.fillStyle = alt ? '#1a1512' : '#171310';
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = 'rgba(255, 220, 160, 0.035)';
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
        }
      }
    }

    // Draw Exit Gate
    if (exitGate.x > 0) {
      const gx = exitGate.x;
      const gy = exitGate.y;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.fillStyle = exitGate.open ? 'rgba(255, 200, 90, 0.25)' : 'rgba(60, 50, 44, 0.5)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = exitGate.open ? '#ffd36e' : '#5e4c3f';
      ctx.stroke();

      if (exitGate.open) {
        ctx.rotate(time * 1.4);
        ctx.strokeStyle = '#f5a623';
        ctx.lineWidth = 2;
        ctx.strokeRect(-9, -9, 18, 18);
      } else {
        ctx.fillStyle = '#3b3029';
        ctx.fillRect(-6, -8, 12, 16);
      }
      ctx.restore();
    }

    // Draw Amber Shards
    for (const s of shards) {
      if (s.taken) continue;
      const bob = Math.sin(time * 3.2 + s.phase) * 3;
      ctx.save();
      ctx.translate(s.x, s.y + bob);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffd36e';
      ctx.shadowColor = '#f5a623';
      ctx.shadowBlur = 12;
      ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#fff5cf';
      ctx.fillRect(-2.5, -2.5, 5, 5);
      ctx.restore();
    }

    // Draw Braziers
    for (const b of braziers) {
      ctx.save();
      ctx.translate(b.x, b.y);
      // Stone pedestal
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#2d231c';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = b.lit ? '#f5a623' : '#6c5848';
      ctx.stroke();

      if (b.lit) {
        const flick = Math.sin(time * 12 + b.flicker) * 2;
        ctx.beginPath();
        ctx.arc(0, -1, 8 + flick * 0.4, 0, Math.PI * 2);
        ctx.fillStyle = '#ff9d1c';
        ctx.shadowColor = '#ffaa22';
        ctx.shadowBlur = 22;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, -2, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fff0b3';
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#181310';
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw Wraiths
    for (const w of wraiths) {
      const hover = Math.sin(time * 4 + w.phase) * 3;
      ctx.save();
      ctx.translate(w.x, w.y + hover);
      ctx.beginPath();
      ctx.arc(0, 0, w.r, 0, Math.PI * 2);
      ctx.fillStyle = w.stun > 0 ? 'rgba(111, 211, 255, 0.35)' : 'rgba(85, 195, 255, 0.85)';
      ctx.shadowColor = '#6fd3ff';
      ctx.shadowBlur = w.stun > 0 ? 6 : 16;
      ctx.fill();
      // eyes
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#071c28';
      ctx.beginPath();
      ctx.arc(-4.5, -2, 2.2, 0, Math.PI * 2);
      ctx.arc(4.5, -2, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw Amber Pulses
    for (const p of pulses) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 211, 110, ${alpha * 0.9})`;
      ctx.lineWidth = 4 * alpha + 1;
      ctx.stroke();
      ctx.restore();
    }

    // Draw Player (Surveyor + Amber Pyrometer staff)
    ctx.save();
    ctx.translate(player.x, player.y);
    if (player.invuln > 0 && Math.floor(time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }
    // Cloak shadow
    ctx.beginPath();
    ctx.arc(0, 3, player.r + 1, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();
    // Body
    ctx.beginPath();
    ctx.arc(0, 0, player.r, 0, Math.PI * 2);
    ctx.fillStyle = '#3b2b20';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d99b43';
    ctx.stroke();
    // Glowing Pyrometer orb held in front
    const orbX = player.facingX * 12;
    const orbY = player.facingY * 12;
    ctx.beginPath();
    ctx.arc(orbX, orbY, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd36e';
    ctx.shadowColor = '#f5a623';
    ctx.shadowBlur = 16;
    ctx.fill();
    ctx.restore();

    // Draw Particles
    for (const pt of particles) {
      const a = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // --- Dynamic Darkness & Warm Lighting Layer ---
    const darkness = (LEVELS[levelIndex] || LEVELS[0]).ambientDarkness;
    lctx.clearRect(0, 0, lightCanvas.width, lightCanvas.height);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = `rgba(6, 5, 8, ${darkness})`;
    lctx.fillRect(0, 0, lightCanvas.width, lightCanvas.height);

    lctx.globalCompositeOperation = 'destination-out';

    // Player pyrometer light radius scales with current heat
    const playerRadius = 95 + (player.heat / player.maxHeat) * 145 + Math.sin(time * 7) * 5;
    punchLight(player.x, player.y, playerRadius);

    // Lit braziers punch warm permanent holes in darkness
    for (const b of braziers) {
      if (b.lit) {
        const flick = Math.sin(time * 10 + b.flicker) * 7;
        punchLight(b.x, b.y, 175 + flick);
      } else {
        punchLight(b.x, b.y, 38); // faint glint so unlit braziers are discoverable
      }
    }

    // Subtle glow on shards, gate, and wraiths
    for (const s of shards) {
      if (!s.taken) punchLight(s.x, s.y, 44);
    }
    if (exitGate.open) punchLight(exitGate.x, exitGate.y, 130);
    for (const w of wraiths) punchLight(w.x, w.y, 52);

    // Draw lighting overlay
    ctx.drawImage(lightCanvas, 0, 0);

    // Soft additive amber wash on player & lit braziers
    ctx.globalCompositeOperation = 'lighter';
    drawAmberWash(player.x, player.y, playerRadius * 0.55, 0.08);
    for (const b of braziers) {
      if (b.lit) drawAmberWash(b.x, b.y, 110, 0.11);
    }
    ctx.globalCompositeOperation = 'source-over';

    ctx.restore();
  }

  function punchLight(x, y, r) {
    const g = lctx.createRadialGradient(x, y, r * 0.08, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.65, 'rgba(0,0,0,0.65)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = g;
    lctx.beginPath();
    lctx.arc(x, y, r, 0, Math.PI * 2);
    lctx.fill();
  }

  function drawAmberWash(x, y, r, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(245, 166, 35, ${alpha})`);
    g.addColorStop(1, 'rgba(245, 166, 35, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // --- Main Loop ---
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Preload first level so the start screen shows the live glowing ruins behind the panel
  loadLevel(0, false);
  requestAnimationFrame(loop);
})();
