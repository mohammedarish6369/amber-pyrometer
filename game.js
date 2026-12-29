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
  const msgRestartBtn = document.getElementById('msg-restart-btn');
  const msgMenuBtn = document.getElementById('msg-menu-btn');
  const msgPanel = document.getElementById('msg-panel');
  const msgEmblem = document.getElementById('msg-emblem');
  const msgTitle = document.getElementById('msg-title');
  const msgBody = document.getElementById('msg-body');
  const msgStats = document.getElementById('msg-stats');
  const muteBtn = document.getElementById('mute-btn');
  const tempReadout = document.getElementById('temp-readout');
  const pyroBarFill = document.getElementById('pyro-bar-fill');
  const pulseBarFill = document.getElementById('pulse-bar-fill');
  const levelTitleEl = document.getElementById('level-title');
  const coresStripEl = document.getElementById('cores-strip');
  const scoreCountEl = document.getElementById('score-count');
  const activationCountEl = document.getElementById('activation-count');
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
    },
    matchSuccess() {
      this.tone(523.2, 659.2, 0.16, 'triangle', 0.09);
      setTimeout(() => this.tone(659.2, 783.9, 0.24, 'triangle', 0.08), 80);
    },
    matchFail() {
      this.tone(180, 110, 0.22, 'sawtooth', 0.07);
    },
    conveyorShift() {
      this.tone(220, 140, 0.16, 'sawtooth', 0.055);
      setTimeout(() => this.tone(330, 440, 0.14, 'triangle', 0.05), 90);
    },
    overheatWarn() {
      this.tone(580, 460, 0.09, 'square', 0.035);
    },
    dripSplash() {
      this.tone(210, 85, 0.16, 'triangle', 0.065);
    }
  };

  // --- Filament Color Matching State (Amber Resin Pyrometer) ---
  const FILAMENT_COLORS = [
    { name: 'AMBER', glow: '#ff9d2e', core: '#ffd466' },
    { name: 'CYAN', glow: '#2de2c6', core: '#b8fff3' },
    { name: 'RUBY', glow: '#ff4d6d', core: '#ffc2d1' },
    { name: 'EMERALD', glow: '#4ade80', core: '#dcfce7' }
  ];
  const pyroMatch = {
    targetIdx: 0,
    selectedIdx: 1,
    feedback: null, // 'correct' | 'wrong' | null
    feedbackTimer: 0,
    shakeTimer: 0,
    activationGlow: 0,
    activationColor: '#ffd466',
    streak: 0,
    activationCount: 0,
    conveyorWarningTimer: 0
  };
  function rollNewTarget() {
    let next = Math.floor(Math.random() * FILAMENT_COLORS.length);
    if (next === pyroMatch.targetIdx) next = (next + 1) % FILAMENT_COLORS.length;
    pyroMatch.targetIdx = next;
  }
  function checkFilamentMatch() {
    if (state !== 'playing') return;
    if (pyroMatch.selectedIdx === pyroMatch.targetIdx) {
      const col = FILAMENT_COLORS[pyroMatch.targetIdx];
      pyroMatch.feedback = 'correct';
      pyroMatch.feedbackTimer = 1.25;
      pyroMatch.activationGlow = 1.0;
      pyroMatch.activationColor = col.glow;
      pyroMatch.streak++;
      pyroMatch.activationCount++;
      // Every 3rd pyrometer activation reverses adjacent conveyor belt directions
      if (pyroMatch.activationCount % 3 === 0 && conveyorBelts.length > 0) {
        pyroMatch.conveyorWarningTimer = 2.6;
        for (const b of conveyorBelts) {
          b.dir *= -1;
          b.boostTimer = 1.4;
          const mx = (b.x1 + b.x2) * 0.5;
          const my = (b.y1 + b.y2) * 0.5;
          spawnParticles(mx, my, 16, '#ff9d2e', 110, 0.65, 2.6);
        }
        audio.conveyorShift();
      }
      player.heat = Math.min(player.maxHeat, player.heat + 18);
      player.pulseCooldown = 0;
      totalShards++;
      shake = Math.max(shake, 6);
      audio.matchSuccess();
      const cx = canvas.width - 104;
      const cy = canvas.height - 78;
      // Expanding activation wave from both the pyrometer and the explorer
      pulses.push({ x: player.x, y: player.y, r: 12, maxR: 185, life: 0.55, maxLife: 0.55 });
      spawnParticles(cx, cy, 26, col.core, 130, 0.75, 3.0);
      spawnParticles(player.x, player.y, 18, col.glow, 120, 0.65, 2.6);
      // Bonus: gently cool any overheating kiln zones nearby
      for (const kz of kilnZones) {
        if (kz.temp > 60) kz.temp = Math.max(35, kz.temp - 20);
      }
      rollNewTarget();
      updateHUD();
    } else {
      pyroMatch.feedback = 'wrong';
      pyroMatch.feedbackTimer = 0.95;
      pyroMatch.shakeTimer = 0.35;
      pyroMatch.streak = 0;
      player.heat = Math.max(2, player.heat - 6);
      audio.matchFail();
      updateHUD();
    }
  }

  // --- Level Definitions ---
  // Legend: '#' wall, '.' floor, 'P' player spawn, 'B' brazier, 'S' amber shard, 'W' wraith, 'E' exit gate
  const LEVELS = [
    {
      name: 'Tutorial · The Training Kiln',
      ambientDarkness: 0.46,
      heatDrain: 0.9,
      isTutorial: true,
      map: [
        '####################',
        '#..................#',
        '#..P.......S.......#',
        '#..................#',
        '#....B........B....#',
        '#..................#',
        '#..................#',
        '#..................#',
        '#...S..........S...#',
        '#..................#',
        '#.........E........#',
        '#..................#',
        '####################'
      ]
    },
    {
      name: 'I · The Fossilized Atrium',
      ambientDarkness: 0.62,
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
      name: 'II · The Amber Crystal Gallery',
      ambientDarkness: 0.68,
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
      name: 'III · The Golden Sanctum',
      ambientDarkness: 0.72,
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
    },
    {
      name: 'IV · The Abyssal Amber Core',
      ambientDarkness: 0.78,
      heatDrain: 4.3,
      map: [
        '####################',
        '#B..S..#..W..#..S.B#',
        '#.####.#.###.#.###.#',
        '#....#...#.#...#...#',
        '#.##.###.#P#.###.#.#',
        '#..W.....#.#.....W.#',
        '####.###.....###.###',
        '#..S.#...#W#...#..S#',
        '#.##.#.#.###.#.#.#.#',
        '#..B.#.#..W..#.#.B.#',
        '#..S...#..E..#...S.#',
        '#......###.###.....#',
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
  let crystals = [];
  let dustMotes = [];
  let kilnZones = [];
  let conveyorBelts = [];
  let amberDrips = [];
  let dripSpawnTimer = 1.6;
  let exitGate = { x: 0, y: 0, open: false };

  // Seeded pseudo-random helper for deterministic cave details
  function hash2D(c, r) {
    const n = Math.sin(c * 127.1 + r * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  const player = {
    x: 96,
    y: 96,
    r: 13,
    vx: 0,
    vy: 0,
    speed: 215,
    accel: 14,
    heat: 92,
    maxHeat: 100,
    pulseCooldown: 0,
    pulseMaxCooldown: 1.0,
    dashCooldown: 0,
    dashTimer: 0,
    facingX: 1,
    facingY: 0,
    angle: 0,
    walkCycle: 0,
    speedRatio: 0,
    invuln: 0
  };

  // --- Input (Responsive Keyboard + Mouse) ---
  const keys = new Set();
  const mouse = { x: canvas.width / 2, y: canvas.height / 2, active: false, lastMoved: 0 };

  function updateMousePos(e) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    mouse.x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    mouse.y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    mouse.active = true;
    mouse.lastMoved = time;
  }

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    keys.add(k);

    // Quick start / continue with Space or Enter
    if ((k === ' ' || k === 'enter') && state !== 'playing') {
      if (state === 'start') startBtn.click();
      else msgBtn.click();
      return;
    }

    if (state === 'playing') {
      if (k === ' ') triggerPulse();
      if (k === 'shift') triggerDash();
      if (k === 'r') loadLevel(levelIndex, false);
      if (k === 'q') pyroMatch.selectedIdx = (pyroMatch.selectedIdx + FILAMENT_COLORS.length - 1) % FILAMENT_COLORS.length;
      if (k === 'e') pyroMatch.selectedIdx = (pyroMatch.selectedIdx + 1) % FILAMENT_COLORS.length;
      if (k === 'f') checkFilamentMatch();
      if (['1', '2', '3', '4'].includes(k)) pyroMatch.selectedIdx = Number(k) - 1;
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('mousemove', updateMousePos);
  canvas.addEventListener('mouseleave', () => { mouse.active = false; });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    updateMousePos(e);
    audio.init();
    if (state !== 'playing') return;

    // Check if clicking inside the Amber Resin Pyrometer widget (bottom-right)
    const cx = canvas.width - 104;
    const cy = canvas.height - 78;
    const n1 = { x: cx - 44, y: cy };
    const n2 = { x: cx + 44, y: cy };
    // Mini color swatch buttons below the nodes
    for (let i = 0; i < FILAMENT_COLORS.length; i++) {
      const sx = cx - 45 + i * 30;
      const sy = cy + 44;
      if (Math.hypot(mouse.x - sx, mouse.y - sy) <= 11) {
        pyroMatch.selectedIdx = i;
        audio.tone(360 + i * 90, 420 + i * 90, 0.08, 'sine', 0.05);
        return;
      }
    }
    // Click right node to cycle filament color
    if (Math.hypot(mouse.x - n2.x, mouse.y - n2.y) <= 26) {
      pyroMatch.selectedIdx = (pyroMatch.selectedIdx + 1) % FILAMENT_COLORS.length;
      audio.tone(420, 520, 0.08, 'sine', 0.05);
      return;
    }
    // Click left node or center conduit to check match
    if (Math.hypot(mouse.x - n1.x, mouse.y - n1.y) <= 26 ||
        (Math.abs(mouse.x - cx) <= 22 && Math.abs(mouse.y - cy) <= 16)) {
      checkFilamentMatch();
      return;
    }

    triggerPulse();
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

  const howtoBtn = document.getElementById('howto-btn');
  const howtoPanel = document.getElementById('howto-panel');
  if (howtoBtn && howtoPanel) {
    howtoBtn.addEventListener('click', () => {
      howtoPanel.classList.toggle('hidden');
    });
  }

  document.querySelectorAll('.lvl-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.init();
      const idx = Number(btn.getAttribute('data-level')) || 0;
      totalShards = 0;
      levelIndex = Math.max(0, Math.min(LEVELS.length - 1, idx));
      startOverlay.classList.add('hidden');
      hud.classList.remove('hidden');
      controlsHint.classList.remove('hidden');
      loadLevel(levelIndex, false);
      state = 'playing';
    });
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

  if (msgRestartBtn) {
    msgRestartBtn.addEventListener('click', () => {
      audio.init();
      messageOverlay.classList.add('hidden');
      loadLevel(levelIndex, false);
      state = 'playing';
    });
  }

  if (msgMenuBtn) {
    msgMenuBtn.addEventListener('click', () => {
      audio.init();
      messageOverlay.classList.add('hidden');
      hud.classList.add('hidden');
      controlsHint.classList.add('hidden');
      startOverlay.classList.remove('hidden');
      state = 'start';
    });
  }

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
    amberDrips = [];
    dripSpawnTimer = 1.6;
    exitGate = { x: 0, y: 0, open: false };

    pyroMatch.conveyorWarningTimer = 0;
    pyroMatch.feedback = null;
    pyroMatch.feedbackTimer = 0;
    pyroMatch.shakeTimer = 0;
    pyroMatch.activationGlow = 0;
    if (!keepShards) {
      player.heat = 95;
      pyroMatch.activationCount = 0;
      pyroMatch.streak = 0;
    } else {
      player.heat = Math.min(player.maxHeat, Math.max(player.heat, 80));
    }
    player.vx = 0;
    player.vy = 0;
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
    // Place Kiln Zones that require specific filament colors
    const zoneSpecs = [
      [{ c: 6, r: 6, colorIdx: 0 }, { c: 13, r: 6, colorIdx: 1 }], // Tutorial: Amber & Cyan
      [{ c: 6, r: 4, colorIdx: 1 }, { c: 13, r: 9, colorIdx: 2 }], // Chamber I: Cyan, Ruby
      [{ c: 4, r: 5, colorIdx: 3 }, { c: 14, r: 3, colorIdx: 1 }, { c: 9, r: 10, colorIdx: 0 }], // Chamber II: Emerald, Cyan, Amber
      [{ c: 3, r: 6, colorIdx: 2 }, { c: 16, r: 6, colorIdx: 3 }, { c: 9, r: 9, colorIdx: 0 }], // Chamber III: Ruby, Emerald, Amber
      [
        { c: 4, r: 3, colorIdx: 2 },   // Top-left: Ruby [3]
        { c: 15, r: 3, colorIdx: 3 },  // Top-right: Emerald [4]
        { c: 4, r: 10, colorIdx: 0 },  // Bottom-left: Amber [1]
        { c: 15, r: 10, colorIdx: 1 }  // Bottom-right: Cyan [2]
      ] // Chamber IV: All 4 colors!
    ];
    kilnZones = (zoneSpecs[idx] || zoneSpecs[0]).map((z) => {
      const pos = tileCenter(z.c, z.r);
      return {
        x: pos.x,
        y: pos.y,
        r: 30,
        colorIdx: z.colorIdx,
        progress: 0,
        activated: false,
        temp: 32 + Math.floor(Math.random() * 14),
        maxTemp: 100,
        melted: false,
        coolTimer: 0,
        safeTime: 0,
        safeBonusFlash: 0,
        pulse: Math.random() * Math.PI * 2
      };
    });

    // Moving conveyor belts transporting amber materials around the kiln zones
    const beltSpecs = [
      [
        { c1: 6, r1: 8, c2: 13, r2: 8, speed: 42 } // Tutorial conveyor connecting the two kiln zones
      ],
      [
        { c1: 6, r1: 5, c2: 13, r2: 5, speed: 52 },
        { c1: 13, r1: 9, c2: 13, r2: 6, speed: 46 }
      ],
      [
        { c1: 4, r1: 6, c2: 9, r2: 6, speed: 50 },
        { c1: 9, r1: 10, c2: 14, r2: 10, speed: 54 }
      ],
      [
        { c1: 3, r1: 7, c2: 9, r2: 7, speed: 52 },
        { c1: 10, r1: 9, c2: 16, r2: 9, speed: 52 }
      ],
      [
        { c1: 4, r1: 5, c2: 15, r2: 5, speed: 62 },
        { c1: 6, r1: 10, c2: 13, r2: 10, speed: 58 },
        { c1: 9, r1: 6, c2: 9, r2: 9, speed: 56 }
      ]
    ];
    conveyorBelts = (beltSpecs[idx] || beltSpecs[0]).map((b) => {
      const p1 = tileCenter(b.c1, b.r1);
      const p2 = tileCenter(b.c2, b.r2);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const items = [];
      const count = Math.max(2, Math.floor(len / 85));
      for (let i = 0; i < count; i++) {
        items.push({
          t: i / count,
          kind: i % 2 === 0 ? 'resin' : 'shard',
          phase: i * 1.3
        });
      }
      return {
        x1: p1.x, y1: p1.y,
        x2: p2.x, y2: p2.y,
        dx: dx / len, dy: dy / len,
        len,
        width: 24,
        speed: b.speed,
        currentSpeed: b.speed,
        dir: 1,
        boostTimer: 0,
        nearPlayer: false,
        offset: 0,
        items
      };
    });
    // Generate glowing crystal clusters & ambient golden dust motes
    crystals = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c] === '#') {
          const h = hash2D(c, r);
          if (h > 0.74) {
            const cx = c * TILE + 12 + hash2D(c + 3, r) * (TILE - 24);
            const cy = OFFSET_Y + r * TILE + 12 + hash2D(c, r + 5) * (TILE - 24);
            crystals.push({
              x: cx,
              y: cy,
              size: 5 + hash2D(c + 7, r + 2) * 5,
              phase: hash2D(c + 1, r + 9) * Math.PI * 2,
              hue: hash2D(c + 4, r + 4) > 0.25 ? 'amber' : 'citrine'
            });
          }
        }
      }
    }
    dustMotes = [];
    for (let i = 0; i < 42; i++) {
      dustMotes.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 14,
        vy: -6 - Math.random() * 14,
        r: 1 + Math.random() * 2.2,
        phase: Math.random() * Math.PI * 2
      });
    }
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

    // Vent excess heat from nearby kiln zones so fragile cores don't melt
    for (const kz of kilnZones) {
      if (Math.hypot(kz.x - player.x, kz.y - player.y) <= maxR) {
        if (kz.temp > 45) {
          kz.temp = Math.max(30, kz.temp - 28);
          spawnParticles(kz.x, kz.y, 10, '#6fd3ff', 95, 0.5, 2.2);
        }
      }
    }

    // Interact with nearby conveyor belts: smoothly reverse direction & boost amber transport
    for (const b of conveyorBelts) {
      const px = player.x - b.x1;
      const py = player.y - b.y1;
      const proj = Math.max(0, Math.min(b.len, px * b.dx + py * b.dy));
      const cx = b.x1 + b.dx * proj;
      const cy = b.y1 + b.dy * proj;
      if (Math.hypot(player.x - cx, player.y - cy) <= maxR * 0.85) {
        b.dir *= -1;
        b.boostTimer = 1.6;
        spawnParticles(cx, cy, 12, '#ffd36e', 95, 0.5, 2.2);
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

    // Always drift golden cave dust motes (even on start screen)
    for (const m of dustMotes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -10) { m.y = canvas.height + 10; m.x = Math.random() * canvas.width; }
      if (m.x < -10) m.x = canvas.width + 10;
      if (m.x > canvas.width + 10) m.x = -10;
    }

    if (state !== 'playing') return;

    const def = LEVELS[levelIndex];

    // Cooldowns & pyrometer feedback timers
    if (player.pulseCooldown > 0) player.pulseCooldown = Math.max(0, player.pulseCooldown - dt);
    if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    if (player.dashTimer > 0) player.dashTimer = Math.max(0, player.dashTimer - dt);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);
    if (pyroMatch.feedbackTimer > 0) {
      pyroMatch.feedbackTimer = Math.max(0, pyroMatch.feedbackTimer - dt);
      if (pyroMatch.feedbackTimer === 0) pyroMatch.feedback = null;
    }
    if (pyroMatch.shakeTimer > 0) pyroMatch.shakeTimer = Math.max(0, pyroMatch.shakeTimer - dt);
    if (pyroMatch.activationGlow > 0) pyroMatch.activationGlow = Math.max(0, pyroMatch.activationGlow - dt * 1.15);
    if (pyroMatch.conveyorWarningTimer > 0) pyroMatch.conveyorWarningTimer = Math.max(0, pyroMatch.conveyorWarningTimer - dt);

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

    const targetSpd = player.dashTimer > 0 ? player.speed * 2.3 : player.speed;
    const targetVx = ix * targetSpd;
    const targetVy = iy * targetSpd;
    const blend = 1 - Math.exp(-player.accel * dt);
    player.vx += (targetVx - player.vx) * blend;
    player.vy += (targetVy - player.vy) * blend;
    moveWithCollisions(player, player.vx * dt, player.vy * dt);

    // Smooth facing angle (follows movement, or aims toward cursor when idle/moving mouse)
    const currentSpd = Math.hypot(player.vx, player.vy);
    player.speedRatio = Math.min(1, currentSpd / player.speed);
    let targetAngle = null;
    if (len > 0) {
      targetAngle = Math.atan2(iy, ix);
    } else if (mouse.active) {
      targetAngle = Math.atan2(mouse.y - player.y, mouse.x - player.x);
    }
    if (targetAngle !== null) {
      let diff = targetAngle - player.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      player.angle += diff * Math.min(1, 14 * dt);
      player.facingX = Math.cos(player.angle);
      player.facingY = Math.sin(player.angle);
    }
    player.walkCycle += currentSpd * dt * 0.085;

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

    // Animate moving conveyor belts & amber materials smoothly between kiln zones
    for (const b of conveyorBelts) {
      if (b.boostTimer > 0) b.boostTimer = Math.max(0, b.boostTimer - dt);
      const targetSpd = b.speed * b.dir * (b.boostTimer > 0 ? 1.8 : 1.0);
      b.currentSpeed += (targetSpd - b.currentSpeed) * Math.min(1, 6 * dt);
      b.offset = ((b.offset + b.currentSpeed * dt) % 24 + 24) % 24;

      for (const it of b.items) {
        it.t = ((it.t + (b.currentSpeed * dt) / b.len) % 1 + 1) % 1;
      }

      // Check proximity for interaction prompt & gentle drift on belt
      const px = player.x - b.x1;
      const py = player.y - b.y1;
      const proj = px * b.dx + py * b.dy;
      const clamped = Math.max(0, Math.min(b.len, proj));
      const cx = b.x1 + b.dx * clamped;
      const cy = b.y1 + b.dy * clamped;
      b.nearPlayer = state === 'playing' && Math.hypot(player.x - cx, player.y - cy) <= 78;

      if (proj >= 0 && proj <= b.len) {
        const perp = Math.abs(px * (-b.dy) + py * b.dx);
        if (perp <= b.width * 0.65) {
          moveWithCollisions(player, b.dx * b.currentSpeed * 0.35 * dt, b.dy * b.currentSpeed * 0.35 * dt);
        }
      }
    }

    // Kiln Zones (require specific filament color & safe temperature to protect fragile cores)
    for (const kz of kilnZones) {
      if (kz.melted) {
        // Damaged fragile core cools down slowly before it can be attempted again
        kz.coolTimer = Math.max(0, kz.coolTimer - dt);
        kz.temp = Math.max(28, kz.temp - 14 * dt);
        if (kz.coolTimer === 0) {
          kz.melted = false;
          kz.progress = 0;
        }
        continue;
      }

      const dist = Math.hypot(kz.x - player.x, kz.y - player.y);
      const inZone = dist <= kz.r + 8;

      // Scaled temperature drift: deeper chambers heat up faster and demand active regulation
      const heatScale = (LEVELS[levelIndex] && LEVELS[levelIndex].isTutorial)
        ? 0.75
        : 1.0 + levelIndex * 0.22;

      if (inZone && pyroMatch.selectedIdx === kz.colorIdx) {
        kz.temp += 18 * heatScale * dt;
      } else if (inZone && pyroMatch.selectedIdx === 1) {
        // Cyan filament helps stabilize / vent heat
        kz.temp = Math.max(25, kz.temp - 15 * dt);
      } else if (kz.activated) {
        // Activated cores steadily heat up and must be monitored & vented across the cavern
        kz.temp += 4.2 * heatScale * dt;
      } else if (levelIndex >= 2) {
        // In deeper chambers, even unactivated kilns slowly absorb ambient furnace heat
        kz.temp += 1.4 * heatScale * dt;
      } else {
        kz.temp = Math.max(28, kz.temp - 2.4 * dt);
      }

      // Overheat warning sparks & soft temperature alert beep
      if (kz.temp >= 78 && Math.random() < 0.25) {
        spawnParticles(kz.x + (Math.random() - 0.5) * 20, kz.y, 1, '#ff4d6d', 45, 0.45, 2.2);
      }
      if (kz.temp >= 84 && Math.floor(time * 2) !== Math.floor((time - dt) * 2)) {
        audio.overheatWarn();
      }

      // Fragile core melts if temperature hits maxTemp
      if (kz.temp >= kz.maxTemp) {
        kz.melted = true;
        kz.activated = false;
        kz.progress = 0;
        kz.coolTimer = 3.5;
        player.heat = Math.max(2, player.heat - 12);
        shake = Math.max(shake, 7);
        audio.hurt();
        spawnParticles(kz.x, kz.y, 22, '#ff4d6d', 120, 0.7, 3);
        updateHUD();
        continue;
      }

      if (kz.activated) {
        // Reward maintaining an activated kiln inside the safe range (40°C - 75°C)
        if (kz.temp >= 40 && kz.temp <= 75) {
          kz.safeTime += dt;
          if (kz.safeTime >= 4.0) {
            kz.safeTime = 0;
            kz.safeBonusFlash = 1.0;
            totalShards++;
            player.heat = Math.min(player.maxHeat, player.heat + 6);
            audio.shard();
            spawnParticles(kz.x, kz.y, 12, '#4ade80', 85, 0.55, 2.4);
            updateHUD();
          }
        } else {
          kz.safeTime = Math.max(0, kz.safeTime - dt * 0.5);
        }
        if (kz.safeBonusFlash > 0) kz.safeBonusFlash = Math.max(0, kz.safeBonusFlash - dt * 1.2);
        continue;
      }

      if (inZone && pyroMatch.selectedIdx === kz.colorIdx) {
        kz.progress = Math.min(1, kz.progress + dt * 1.25);
        if (kz.progress >= 1) {
          kz.activated = true;
          kz.temp = Math.min(72, kz.temp + 10);
          player.heat = Math.min(player.maxHeat, player.heat + 16);
          totalShards++;
          shake = Math.max(shake, 5);
          audio.matchSuccess();
          spawnParticles(kz.x, kz.y, 24, FILAMENT_COLORS[kz.colorIdx].core, 125, 0.75, 3);
          updateHUD();
        }
      } else {
        kz.progress = Math.max(0, kz.progress - dt * 0.55);
      }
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

    // Victory / Level Completion: strictly requires EVERY kiln zone to be activated, unmelted, and safe (<= 75°C)
    const allKilnsRegulated = kilnZones.length > 0 && kilnZones.every((kz) => kz.activated && !kz.melted && kz.temp <= 75);
    if (allKilnsRegulated) {
      audio.gateOpen();
      if (levelIndex < LEVELS.length - 1) {
        state = 'level_clear';
        showOverlay(
          'ALL KILNS REGULATED',
          `Every fragile amber core is stabilized! Ready for ${LEVELS[levelIndex + 1].name}.`,
          `<span>Kilns: ${kilnZones.length}/${kilnZones.length}</span><span>Shards: ${totalShards}</span><span>Temp: ${Math.round(player.heat)}°C</span>`,
          'NEXT LEVEL'
        );
      } else {
        state = 'victory';
        showOverlay(
          'THE SANCTUM REIGNITED',
          'All kiln zones across the amber cavern are regulated. You saved the fragile cores!',
          `<span>Total Shards: ${totalShards}</span><span>Final Temp: ${Math.round(player.heat)}°C</span>`,
          'PLAY AGAIN'
        );
      }
      return;
    }

    // Exit Gate only clears once all kilns are also regulated
    if (exitGate.open && allKilnsRegulated && Math.hypot(exitGate.x - player.x, exitGate.y - player.y) < 28) {
      if (levelIndex < LEVELS.length - 1) {
        state = 'level_clear';
        showOverlay(
          'CHAMBER CLEARED',
          `The heat holds steady. Descend deeper into ${LEVELS[levelIndex + 1].name}.`,
          `<span>Shards: ${totalShards}</span><span>Temp: ${Math.round(player.heat)}°C</span>`,
          'NEXT LEVEL'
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

    // Falling & hardening amber resin drips (dangerous obstacles to avoid)
    const isTut = LEVELS[levelIndex] && LEVELS[levelIndex].isTutorial;
    dripSpawnTimer -= dt;
    if (dripSpawnTimer <= 0) {
      const interval = isTut ? 3.2 : Math.max(1.05, 2.3 - levelIndex * 0.35);
      dripSpawnTimer = interval;
      // Pick a walkable floor tile
      for (let tries = 0; tries < 12; tries++) {
        const rc = 1 + Math.floor(Math.random() * (COLS - 2));
        const rr = 1 + Math.floor(Math.random() * (ROWS - 2));
        if (!isWall(rc, rr)) {
          const pos = tileCenter(rc, rr);
          amberDrips.push({
            x: pos.x + (Math.random() - 0.5) * 18,
            y: pos.y + (Math.random() - 0.5) * 18,
            dropY: pos.y - 240,
            phase: 'warn', // 'warn' -> 'fall' -> 'hardened'
            timer: 0.9,
            r: 16
          });
          break;
        }
      }
    }

    for (let i = amberDrips.length - 1; i >= 0; i--) {
      const d = amberDrips[i];
      if (d.phase === 'warn') {
        d.timer -= dt;
        if (d.timer <= 0) {
          d.phase = 'fall';
        }
      } else if (d.phase === 'fall') {
        d.dropY += 460 * dt;
        if (d.dropY >= d.y) {
          d.dropY = d.y;
          d.phase = 'hardened';
          d.timer = 4.2;
          audio.dripSplash();
          spawnParticles(d.x, d.y, 16, '#ffd36e', 110, 0.5, 2.8);
          // Damage player if hit by falling drip impact
          if (Math.hypot(player.x - d.x, player.y - d.y) < player.r + d.r && player.invuln <= 0) {
            player.heat = Math.max(0, player.heat - 14);
            player.invuln = 0.9;
            shake = Math.max(shake, 7);
            audio.hurt();
          }
        }
      } else if (d.phase === 'hardened') {
        d.timer -= dt;
        // Dangerous hardened amber resin spike contact check
        if (Math.hypot(player.x - d.x, player.y - d.y) < player.r + d.r - 3 && player.invuln <= 0) {
          player.heat = Math.max(0, player.heat - 10);
          player.invuln = 0.85;
          shake = Math.max(shake, 6);
          audio.hurt();
          spawnParticles(player.x, player.y, 10, '#ff7b3b', 90, 0.45, 2.2);
        }
        if (d.timer <= 0) {
          amberDrips.splice(i, 1);
        }
      }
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
    if (msgPanel && msgEmblem) {
      msgPanel.classList.remove('victory', 'gameover');
      msgEmblem.classList.remove('victory', 'gameover');
      if (state === 'victory' || state === 'level_clear') {
        msgPanel.classList.add('victory');
        msgEmblem.classList.add('victory');
      } else if (state === 'game_over') {
        msgPanel.classList.add('gameover');
        msgEmblem.classList.add('gameover');
      }
    }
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
    if (scoreCountEl) {
      const score = totalShards * 100 + pyroMatch.activationCount * 150 + kilnZones.filter((k) => k.activated).length * 250;
      scoreCountEl.textContent = `${score}`;
    }
    if (activationCountEl) {
      activationCountEl.textContent = `${pyroMatch.activationCount}`;
    }
    if (coresStripEl) {
      coresStripEl.innerHTML = kilnZones.map((kz, i) => {
        const cls = kz.melted ? 'melted' : kz.temp >= 76 ? 'hot' : kz.activated ? 'safe' : '';
        const status = kz.melted ? 'MELT' : kz.temp >= 76 ? 'HOT' : kz.activated ? 'OK' : `${Math.round(kz.temp)}°`;
        return `<span class="core-badge ${cls}">C${i + 1}:${status}</span>`;
      }).join('');
    }
  }

  // --- Rendering ---
  function render() {
    ctx.save();
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    // Base cavern background gradient (warm golden-amber cave depth)
    const bgGrad = ctx.createRadialGradient(
      canvas.width * 0.5, canvas.height * 0.45, 60,
      canvas.width * 0.5, canvas.height * 0.5, canvas.width * 0.65
    );
    bgGrad.addColorStop(0, '#3a220c');
    bgGrad.addColorStop(0.55, '#211308');
    bgGrad.addColorStop(1, '#120a05');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw fossilized amber cave floor & golden walls
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * TILE;
        const y = OFFSET_Y + r * TILE;
        const h = hash2D(c, r);

        if (grid[r][c] === '#') {
          // Layered golden fossilized amber rock wall
          const wg = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
          wg.addColorStop(0, '#6e4112');
          wg.addColorStop(0.45, '#4c2b0c');
          wg.addColorStop(1, '#2d1807');
          ctx.fillStyle = wg;
          ctx.fillRect(x, y, TILE, TILE);

          // Inner translucent honey-amber facet
          ctx.fillStyle = h > 0.5 ? 'rgba(217, 140, 42, 0.28)' : 'rgba(184, 108, 28, 0.22)';
          ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 11);

          // Fossilized strata / gold vein lines
          ctx.strokeStyle = 'rgba(255, 208, 102, 0.22)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x + 4, y + 10 + h * 12);
          ctx.quadraticCurveTo(x + TILE * 0.5, y + 6 + (1 - h) * 18, x + TILE - 4, y + 18 + h * 10);
          ctx.stroke();

          // Occasional embedded fossil spiral (ammonite) inside amber wall
          if (h > 0.82) {
            ctx.save();
            ctx.translate(x + TILE * 0.5, y + TILE * 0.45);
            ctx.strokeStyle = 'rgba(255, 224, 140, 0.35)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            for (let a = 0; a < Math.PI * 3.5; a += 0.3) {
              const rad = a * 1.1;
              const px = Math.cos(a) * rad;
              const py = Math.sin(a) * rad;
              if (a === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
            ctx.restore();
          }

          // Glowing golden edge highlight
          ctx.fillStyle = 'rgba(255, 198, 92, 0.32)';
          ctx.fillRect(x + 1, y + TILE - 4, TILE - 2, 2.5);
          ctx.fillStyle = 'rgba(255, 232, 165, 0.16)';
          ctx.fillRect(x + 1, y + 1, TILE - 2, 2);

          ctx.strokeStyle = 'rgba(20, 10, 4, 0.55)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
        } else {
          // Warm amber-dusted cave floor
          const alt = (r + c) % 2 === 0;
          ctx.fillStyle = alt ? '#24160b' : '#1f130a';
          ctx.fillRect(x, y, TILE, TILE);

          // Subtle golden mosaic inlay
          if (h > 0.65) {
            ctx.fillStyle = 'rgba(245, 166, 35, 0.06)';
            ctx.fillRect(x + 6, y + 6, TILE - 12, TILE - 12);
          }

          ctx.strokeStyle = 'rgba(255, 200, 100, 0.065)';
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
        }
      }
    }

    // Draw glowing crystal clusters embedded in the amber walls
    for (const cr of crystals) {
      const pulse = 0.78 + Math.sin(time * 2.6 + cr.phase) * 0.22;
      ctx.save();
      ctx.translate(cr.x, cr.y);
      ctx.shadowColor = cr.hue === 'amber' ? '#ffaa22' : '#ffe066';
      ctx.shadowBlur = 14 * pulse;

      // Draw 3-shard crystal cluster
      for (let i = -1; i <= 1; i++) {
        ctx.save();
        ctx.rotate(i * 0.42);
        const sz = cr.size * (i === 0 ? 1.15 : 0.78);
        ctx.beginPath();
        ctx.moveTo(0, -sz);
        ctx.lineTo(sz * 0.48, 0);
        ctx.lineTo(0, sz * 0.75);
        ctx.lineTo(-sz * 0.48, 0);
        ctx.closePath();
        ctx.fillStyle = cr.hue === 'amber'
          ? `rgba(255, 195, 70, ${0.75 * pulse})`
          : `rgba(255, 238, 130, ${0.8 * pulse})`;
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 252, 225, 0.65)';
        ctx.beginPath();
        ctx.moveTo(0, -sz * 0.7);
        ctx.lineTo(sz * 0.18, -sz * 0.1);
        ctx.lineTo(0, sz * 0.2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // Draw tutorial guide signs directly on the cavern floor in the Training Kiln
    if (LEVELS[levelIndex] && LEVELS[levelIndex].isTutorial) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 224, 140, 0.85)';
      ctx.fillText('1. SELECT [1-4] OR [E] → MATCH & PRESS [F]', canvas.width * 0.5, 92);
      ctx.fillStyle = 'rgba(111, 211, 255, 0.85)';
      ctx.fillText('2. PRESS [SPACE] OR USE CYAN [2] TO COOL KILNS', canvas.width * 0.5, 114);
      ctx.fillStyle = 'rgba(243, 232, 210, 0.72)';
      ctx.fillText('3. LIGHT BOTH BRAZIERS TO OPEN THE EXIT GATE', canvas.width * 0.5, 560);
      ctx.restore();
    }

    // Draw moving conveyor belts transporting amber materials around kiln zones
    for (const b of conveyorBelts) {
      const angle = Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
      ctx.save();
      ctx.translate(b.x1, b.y1);
      ctx.rotate(angle);

      // Belt track base & brass rails (glows when player is near to interact)
      ctx.fillStyle = '#2a1d14';
      ctx.fillRect(0, -b.width / 2, b.len, b.width);
      ctx.fillStyle = b.boostTimer > 0 ? '#ffe291' : b.nearPlayer ? '#ffd36e' : '#b98234';
      ctx.fillRect(0, -b.width / 2, b.len, 2.5);
      ctx.fillRect(0, b.width / 2 - 2.5, b.len, 2.5);

      // Animated scrolling slats / directional chevrons matching current direction
      ctx.strokeStyle = b.boostTimer > 0 ? 'rgba(255, 224, 130, 0.72)' : 'rgba(255, 200, 100, 0.35)';
      ctx.lineWidth = 2;
      const chevDir = b.currentSpeed >= 0 ? 1 : -1;
      for (let x = b.offset - 24; x < b.len + 24; x += 24) {
        if (x < 4 || x > b.len - 4) continue;
        ctx.beginPath();
        ctx.moveTo(x - 3 * chevDir, -b.width / 2 + 5);
        ctx.lineTo(x + 3 * chevDir, 0);
        ctx.lineTo(x - 3 * chevDir, b.width / 2 - 5);
        ctx.stroke();
      }

      // End rollers
      ctx.fillStyle = '#d99b43';
      ctx.beginPath();
      ctx.arc(0, 0, b.width * 0.42, 0, Math.PI * 2);
      ctx.arc(b.len, 0, b.width * 0.42, 0, Math.PI * 2);
      ctx.fill();

      // Transported amber materials gliding smoothly between kiln zones
      for (const it of b.items) {
        const ix = it.t * b.len;
        const bob = Math.sin(time * 5 + it.phase) * 1.2;
        // Smooth ease/fade at belt ends so items enter and leave cleanly
        const edgeFade = Math.min(1, it.t * 8, (1 - it.t) * 8);
        ctx.save();
        ctx.translate(ix, bob);
        ctx.scale(0.6 + 0.4 * edgeFade, 0.6 + 0.4 * edgeFade);
        ctx.globalAlpha = edgeFade;
        if (it.kind === 'resin') {
          ctx.fillStyle = '#f5a623';
          ctx.shadowColor = '#f5a623';
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffe9a6';
          ctx.beginPath();
          ctx.arc(-1.5, -1.5, 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#ffd36e';
          ctx.shadowColor = '#ffaa22';
          ctx.shadowBlur = 8;
          ctx.fillRect(-4.5, -4.5, 9, 9);
        }
        ctx.restore();
      }

      // Interaction prompt when explorer is near the conveyor belt
      if (b.nearPlayer) {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 224, 140, 0.9)';
        ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(b.boostTimer > 0 ? 'BOOSTED!' : 'REVERSE [SPACE]', b.len * 0.5, -b.width / 2 - 7);
        ctx.restore();
      }

      ctx.restore();
    }

    // Draw Kiln Zones (color-coded rune pads responding to pyrometer filaments)
    for (const kz of kilnZones) {
      const col = FILAMENT_COLORS[kz.colorIdx];
      const pulse = 0.75 + Math.sin(time * 3.5 + kz.pulse) * 0.25;
      const playerInZone = state === 'playing' && Math.hypot(kz.x - player.x, kz.y - player.y) <= kz.r + 8;
      const colorMatches = pyroMatch.selectedIdx === kz.colorIdx;

      ctx.save();
      ctx.translate(kz.x, kz.y);

      // Base rune circle
      ctx.beginPath();
      ctx.arc(0, 0, kz.r, 0, Math.PI * 2);
      ctx.fillStyle = kz.activated
        ? `${col.glow}33`
        : playerInZone && !colorMatches
          ? 'rgba(255, 77, 109, 0.14)'
          : 'rgba(20, 12, 6, 0.55)';
      ctx.fill();

      ctx.lineWidth = kz.activated ? 3 : 2;
      ctx.strokeStyle = kz.activated ? col.core : col.glow;
      ctx.shadowColor = col.glow;
      ctx.shadowBlur = kz.activated ? 18 : 8 * pulse;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Progress charge arc when matching filament inside zone
      if (!kz.activated && kz.progress > 0) {
        ctx.beginPath();
        ctx.arc(0, 0, kz.r - 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * kz.progress);
        ctx.strokeStyle = col.core;
        ctx.lineWidth = 4;
        ctx.stroke();
      }

      // Fragile Amber Core crystal inside each Kiln Zone
      ctx.save();
      const stress = Math.max(0, (kz.temp - 60) / 40);
      if (stress > 0 && !kz.melted) {
        ctx.translate(
          (Math.random() - 0.5) * stress * 3.5,
          (Math.random() - 0.5) * stress * 3.5
        );
      }
      if (kz.melted) {
        // Cracked melted amber core remnants
        ctx.fillStyle = 'rgba(120, 40, 30, 0.75)';
        ctx.beginPath();
        ctx.moveTo(-7, -3);
        ctx.lineTo(-1, -8);
        ctx.lineTo(3, 0);
        ctx.lineTo(-5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(2, -6);
        ctx.lineTo(8, -1);
        ctx.lineTo(5, 7);
        ctx.lineTo(1, 2);
        ctx.closePath();
        ctx.fill();
      } else {
        // Intact fragile amber core orb
        const coreScale = 1 + Math.sin(time * (kz.activated ? 5 : 2.5) + kz.pulse) * 0.08;
        ctx.scale(coreScale, coreScale);
        const cg = ctx.createRadialGradient(-2, -3, 1, 0, 0, 11);
        if (kz.temp >= 80) {
          cg.addColorStop(0, '#fff2e6');
          cg.addColorStop(0.5, '#ff7b3b');
          cg.addColorStop(1, '#c41e3a');
        } else {
          cg.addColorStop(0, '#fff8d6');
          cg.addColorStop(0.5, kz.activated ? col.core : '#f5a623');
          cg.addColorStop(1, kz.activated ? col.glow : '#a85a12');
        }
        ctx.fillStyle = cg;
        ctx.shadowColor = kz.temp >= 80 ? '#ff4d6d' : (kz.activated ? col.glow : '#f5a623');
        ctx.shadowBlur = kz.temp >= 80 ? 18 : 12;
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.lineTo(9, -3);
        ctx.lineTo(7, 8);
        ctx.lineTo(0, 11);
        ctx.lineTo(-7, 8);
        ctx.lineTo(-9, -3);
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;

        // Hairline heat fracture cracks when overheating
        if (kz.temp >= 65) {
          ctx.strokeStyle = kz.temp >= 80 ? '#fff0f3' : 'rgba(60, 15, 5, 0.75)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(-2, -8);
          ctx.lineTo(1, -1);
          ctx.lineTo(-3, 5);
          ctx.moveTo(1, -1);
          ctx.lineTo(5, 3);
          ctx.stroke();
        }
      }
      ctx.restore();

      // Label above zone
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      if (kz.melted) {
        ctx.fillStyle = '#ff4d6d';
        ctx.fillText('CORE MELTED!', 0, -kz.r - 5);
      } else if (kz.temp >= 80) {
        ctx.fillStyle = Math.floor(time * 8) % 2 === 0 ? '#ff4d6d' : '#ffd36e';
        ctx.fillText('OVERHEAT! [SPACE]', 0, -kz.r - 5);
      } else if (kz.activated) {
        ctx.fillStyle = col.core;
        ctx.fillText('ACTIVE', 0, -kz.r - 5);
      } else if (playerInZone && !colorMatches) {
        ctx.fillStyle = '#ff7b93';
        ctx.fillText(`NEED ${col.name} [${kz.colorIdx + 1}]`, 0, -kz.r - 5);
      } else {
        ctx.fillStyle = col.core;
        ctx.fillText(`${col.name} [${kz.colorIdx + 1}]`, 0, -kz.r - 5);
      }

      // Live temperature gauge arc with highlighted SAFE range (40°C - 75°C)
      const tempRatio = Math.max(0, Math.min(1, kz.temp / kz.maxTemp));
      const inSafeRange = kz.temp >= 40 && kz.temp <= 75;
      const tempColor = kz.temp >= 80 ? '#ff4d6d' : inSafeRange ? '#4ade80' : '#ff9d2e';
      const arcStart = Math.PI * 0.15;
      const arcSpan = Math.PI * 0.7;

      // Track background
      ctx.beginPath();
      ctx.arc(0, 0, kz.r + 5, arcStart, arcStart + arcSpan);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Safe range bracket (40% to 75%)
      ctx.beginPath();
      ctx.arc(0, 0, kz.r + 5, arcStart + arcSpan * 0.4, arcStart + arcSpan * 0.75);
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.42)';
      ctx.lineWidth = 6;
      ctx.stroke();

      // Active temperature fill
      ctx.beginPath();
      ctx.arc(0, 0, kz.r + 5, arcStart, arcStart + arcSpan * tempRatio);
      ctx.strokeStyle = tempColor;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = tempColor;
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      const suffix = kz.safeBonusFlash > 0 ? ' · SAFE +1!' : inSafeRange ? ' · SAFE' : '';
      ctx.fillText(`${Math.round(kz.temp)}°C${suffix}`, 0, kz.r + 16);

      ctx.restore();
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

        // Interaction ring when player is within Space/Click Amber Pulse range
        const dToPlayer = Math.hypot(b.x - player.x, b.y - player.y);
        if (state === 'playing' && dToPlayer <= 155) {
          const ringPulse = 0.55 + Math.sin(time * 7) * 0.35;
          ctx.beginPath();
          ctx.arc(0, 0, 20 + Math.sin(time * 5) * 2.5, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 211, 110, ${ringPulse * 0.7})`;
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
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

    // Draw Explorer Character with smooth walk & idle animations
    ctx.save();
    ctx.translate(player.x, player.y);
    if (player.invuln > 0 && Math.floor(time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    const walk = Math.sin(player.walkCycle) * player.speedRatio;
    const bob = Math.abs(Math.sin(player.walkCycle)) * 2.2 * player.speedRatio;
    const breathe = Math.sin(time * 3.2) * 0.7;

    // Ground contact shadow
    ctx.beginPath();
    ctx.ellipse(0, 7, player.r + 1 - bob * 0.3, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.fill();

    // Rotate character smoothly along facing angle
    ctx.save();
    ctx.translate(0, -bob + breathe * 0.4);
    ctx.rotate(player.angle);

    // Animated boots
    ctx.fillStyle = '#2a1a10';
    ctx.beginPath();
    ctx.ellipse(walk * 5, -6, 5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-walk * 5, 6, 5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Flowing explorer scarf / cape trailing behind
    const sway = Math.sin(time * 6 + player.walkCycle * 0.6) * (2.5 + player.speedRatio * 3.5);
    ctx.fillStyle = '#b94828';
    ctx.beginPath();
    ctx.moveTo(-4, -5);
    ctx.quadraticCurveTo(-14, sway * 0.5, -20 - player.speedRatio * 5, sway);
    ctx.lineTo(-18 - player.speedRatio * 4, 4 + sway * 0.8);
    ctx.quadraticCurveTo(-11, 5 + sway * 0.3, -4, 5);
    ctx.closePath();
    ctx.fill();

    // Leather backpack with brass buckle
    ctx.fillStyle = '#6c4223';
    ctx.fillRect(-13, -7, 7, 14);
    ctx.fillStyle = '#d99b43';
    ctx.fillRect(-11, -2, 2.5, 4);

    // Explorer cloak / tunic shoulders
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 11.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#4e3522';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#d99b43';
    ctx.stroke();

    // Explorer head & wide-brimmed amber-expedition hat
    ctx.beginPath();
    ctx.arc(1, 0, 8.2, 0, Math.PI * 2);
    ctx.fillStyle = '#7a5230';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#e0a952';
    ctx.stroke();

    // Hat crown
    ctx.beginPath();
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#9b6b3e';
    ctx.fill();

    // Brass goggles strap on front rim
    ctx.fillStyle = '#ffd36e';
    ctx.fillRect(5.2, -3.5, 2.2, 2.5);
    ctx.fillRect(5.2, 1.0, 2.2, 2.5);

    // Extended arm holding the Amber Pyrometer lantern
    const lanternSway = Math.sin(player.walkCycle * 0.5) * 1.4 * player.speedRatio;
    ctx.strokeStyle = '#c28b3b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(4, 7);
    ctx.lineTo(14, 7 + lanternSway);
    ctx.stroke();

    // Glowing Amber Pyrometer orb
    const orbFlicker = Math.sin(time * 11) * 0.6;
    ctx.beginPath();
    ctx.arc(15.5, 7 + lanternSway, 4.8 + orbFlicker * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd36e';
    ctx.shadowColor = '#f5a623';
    ctx.shadowBlur = 18;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(15.5, 7 + lanternSway, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = '#fff9df';
    ctx.fill();

    ctx.restore();
    ctx.restore();

    // Draw falling & hardening amber resin drips
    for (const d of amberDrips) {
      ctx.save();
      if (d.phase === 'warn') {
        const pulse = 0.4 + Math.sin(time * 18) * 0.35;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * (0.65 + (1 - d.timer / 0.9) * 0.45), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 110, 48, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (d.phase === 'fall') {
        // Shadow on floor
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r * 0.65, d.r * 0.35, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fill();
        // Falling molten amber drop
        ctx.fillStyle = '#ff9d2e';
        ctx.shadowColor = '#f5a623';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(d.x, d.dropY - 14);
        ctx.quadraticCurveTo(d.x + 8, d.dropY, d.x, d.dropY + 7);
        ctx.quadraticCurveTo(d.x - 8, d.dropY, d.x, d.dropY - 14);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (d.phase === 'hardened') {
        const fade = Math.min(1, d.timer / 0.8);
        ctx.globalAlpha = fade;
        ctx.translate(d.x, d.y);
        // Hardened amber puddle
        ctx.beginPath();
        ctx.ellipse(0, 2, d.r, d.r * 0.72, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#9e4710';
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#ff9d2e';
        ctx.stroke();
        // Sharp crystallized amber spike
        ctx.beginPath();
        ctx.moveTo(-6, 4);
        ctx.lineTo(0, -10);
        ctx.lineTo(6, 4);
        ctx.closePath();
        ctx.fillStyle = '#d96b1b';
        ctx.fill();
        ctx.fillStyle = '#ffd466';
        ctx.beginPath();
        ctx.moveTo(-2, 1);
        ctx.lineTo(0, -8);
        ctx.lineTo(2, 1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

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

    // Subtle glow on shards, gate, wraiths, and crystals
    for (const s of shards) {
      if (!s.taken) punchLight(s.x, s.y, 48);
    }
    for (const cr of crystals) {
      const pulse = 0.85 + Math.sin(time * 2.6 + cr.phase) * 0.15;
      punchLight(cr.x, cr.y, 58 * pulse);
    }
    for (const kz of kilnZones) {
      punchLight(kz.x, kz.y, kz.activated ? 105 : 70);
    }
    if (exitGate.open) punchLight(exitGate.x, exitGate.y, 130);
    for (const w of wraiths) punchLight(w.x, w.y, 52);

    // Draw lighting overlay
    ctx.drawImage(lightCanvas, 0, 0);

    // Soft additive amber wash on player, lit braziers, and crystals
    ctx.globalCompositeOperation = 'lighter';
    drawAmberWash(player.x, player.y, playerRadius * 0.58, 0.1);
    for (const b of braziers) {
      if (b.lit) drawAmberWash(b.x, b.y, 120, 0.12);
    }
    for (const cr of crystals) {
      const pulse = 0.75 + Math.sin(time * 2.6 + cr.phase) * 0.25;
      drawAmberWash(cr.x, cr.y, 38, 0.12 * pulse);
    }

    // Floating golden dust motes over the cavern
    for (const m of dustMotes) {
      const twinkle = 0.35 + 0.65 * Math.sin(time * 2.2 + m.phase);
      ctx.fillStyle = `rgba(255, 218, 120, ${0.42 * twinkle})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Diegetic Amber Resin Pyrometer with two connected nodes & distinct colored filaments
    if (state === 'playing') {
      drawResinPyrometer();
    }

    // Visual warning banner when conveyor belt directions reverse
    if (state === 'playing' && pyroMatch.conveyorWarningTimer > 0) {
      const flash = 0.65 + Math.sin(time * 16) * 0.35;
      ctx.save();
      ctx.translate(canvas.width * 0.5, 68);
      ctx.globalAlpha = Math.min(1, pyroMatch.conveyorWarningTimer) * flash;
      ctx.fillStyle = 'rgba(32, 12, 8, 0.88)';
      ctx.strokeStyle = '#ff9d2e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-158, -17, 316, 34, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffd36e';
      ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚠ CONVEYOR DIRECTIONS REVERSED! ⚠', 0, 4);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawResinPyrometer() {
    const shakeX = pyroMatch.shakeTimer > 0 ? Math.sin(time * 60) * 5 * (pyroMatch.shakeTimer / 0.35) : 0;
    const cx = canvas.width - 104 + shakeX;
    const cy = canvas.height - 78;
    const n1 = { x: cx - 44, y: cy }; // Left node: Target filament color
    const n2 = { x: cx + 44, y: cy }; // Right node: Player selectable filament color
    const r = 24;

    const targetCol = FILAMENT_COLORS[pyroMatch.targetIdx];
    const selectedCol = FILAMENT_COLORS[pyroMatch.selectedIdx];
    const isMatched = pyroMatch.selectedIdx === pyroMatch.targetIdx;

    ctx.save();

    // Brass backing plate with feedback border flash
    let borderCol = 'rgba(217, 155, 67, 0.48)';
    if (pyroMatch.feedback === 'correct') borderCol = '#4ade80';
    else if (pyroMatch.feedback === 'wrong') borderCol = '#ff4d6d';

    ctx.fillStyle = 'rgba(18, 11, 7, 0.86)';
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = pyroMatch.feedback ? 3 : 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - 86, cy - 42, 172, 108, 16);
    ctx.fill();
    ctx.stroke();

    // Subtle feedback glow halo around plate
    if (pyroMatch.feedback) {
      ctx.save();
      ctx.shadowColor = pyroMatch.feedback === 'correct' ? '#4ade80' : '#ff4d6d';
      ctx.shadowBlur = 22;
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(cx - 86, cy - 42, 172, 108, 16);
      ctx.stroke();
      ctx.restore();
    }

    // Glowing activation surge rings radiating outward on successful activation
    if (pyroMatch.activationGlow > 0) {
      const a = pyroMatch.activationGlow;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const waveR = 30 + (1 - a) * 140;
      ctx.beginPath();
      ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
      ctx.strokeStyle = pyroMatch.activationColor;
      ctx.globalAlpha = a * 0.75;
      ctx.lineWidth = 5 * a + 1;
      ctx.stroke();

      const wash = ctx.createRadialGradient(cx, cy, 10, cx, cy, 125);
      wash.addColorStop(0, pyroMatch.activationColor);
      wash.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = a * 0.28;
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.arc(cx, cy, 125, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Connecting brass-and-glass conduit between the two nodes
    ctx.strokeStyle = '#6e491c';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(n1.x + r - 4, n1.y);
    ctx.lineTo(n2.x - r + 4, n2.y);
    ctx.stroke();

    ctx.strokeStyle = isMatched ? 'rgba(74, 222, 128, 0.65)' : 'rgba(255, 210, 125, 0.35)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(n1.x + r - 2, n1.y);
    ctx.lineTo(n2.x - r + 2, n2.y);
    ctx.stroke();

    // Traveling energy spark along the conduit
    const sparkT = (Math.sin(time * 3.0) + 1) * 0.5;
    const sx = n1.x + r - 2 + (n2.x - n1.x - 2 * r + 4) * sparkT;
    ctx.beginPath();
    ctx.arc(sx, cy, 3.4, 0, Math.PI * 2);
    const spCol = sparkT < 0.5 ? targetCol.glow : selectedCol.glow;
    ctx.fillStyle = spCol;
    ctx.shadowColor = spCol;
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Draw Target node (left) & Selectable node (right)
    drawResinNode(n1.x, n1.y, r, {
      glowColor: targetCol.glow,
      filamentColor: targetCol.core,
      intensity: 0.9,
      label: 'TARGET',
      coilPhase: time * 7
    });

    drawResinNode(n2.x, n2.y, r, {
      glowColor: selectedCol.glow,
      filamentColor: selectedCol.core,
      intensity: 0.95,
      label: 'SELECT (E)',
      coilPhase: time * 9 + 1.7
    });

    // Mini clickable filament color swatches (1-4)
    for (let i = 0; i < FILAMENT_COLORS.length; i++) {
      const col = FILAMENT_COLORS[i];
      const swX = cx - 45 + i * 30;
      const swY = cy + 44;
      const active = i === pyroMatch.selectedIdx;
      ctx.beginPath();
      ctx.arc(swX, swY, active ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = col.glow;
      ctx.shadowColor = col.glow;
      ctx.shadowBlur = active ? 12 : 4;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = active ? 2.5 : 1;
      ctx.strokeStyle = active ? '#ffffff' : 'rgba(255,255,255,0.35)';
      ctx.stroke();

      ctx.fillStyle = '#18100a';
      ctx.font = 'bold 8px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), swX, swY + 3);
    }

    // Floating status / feedback banner above the pyrometer
    ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    if (pyroMatch.feedback === 'correct') {
      ctx.fillStyle = '#4ade80';
      ctx.fillText('ACTIVATED! +18°C', cx, cy - 50);
    } else if (pyroMatch.feedback === 'wrong') {
      ctx.fillStyle = '#ff4d6d';
      ctx.fillText('MISMATCH! -6°C', cx, cy - 50);
    } else if (isMatched) {
      ctx.fillStyle = '#ffd36e';
      ctx.fillText('ACTIVATE [F] / CLICK', cx, cy - 50);
    } else {
      ctx.fillStyle = 'rgba(243, 232, 210, 0.72)';
      ctx.fillText(`MATCH: ${targetCol.name}`, cx, cy - 50);
    }

    ctx.restore();
  }

  function drawResinNode(x, y, r, opts) {
    ctx.save();
    ctx.translate(x, y);

    // Translucent fossilized amber resin dome
    const rg = ctx.createRadialGradient(-r * 0.25, -r * 0.3, 2, 0, 0, r);
    rg.addColorStop(0, 'rgba(255, 224, 140, 0.42)');
    rg.addColorStop(0.55, 'rgba(196, 118, 28, 0.38)');
    rg.addColorStop(1, 'rgba(84, 42, 10, 0.85)');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = rg;
    ctx.fill();

    // Inner filament glow
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
    ctx.fillStyle = opts.glowColor;
    ctx.globalAlpha = 0.22 * opts.intensity;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Glowing coiled filament inside the resin node
    ctx.strokeStyle = opts.filamentColor;
    ctx.shadowColor = opts.glowColor;
    ctx.shadowBlur = 12 * opts.intensity;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = -3; i <= 3; i++) {
      const fx = i * 3.8;
      const fy = Math.sin(i * 1.6 + opts.coilPhase) * 6.5;
      if (i === -3) ctx.moveTo(fx, fy);
      else ctx.lineTo(fx, fy);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Glassy resin specular highlight
    ctx.beginPath();
    ctx.ellipse(-7, -9, 6, 3.2, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 250, 225, 0.35)';
    ctx.fill();

    // Brass mounting ring
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#d99b43';
    ctx.stroke();

    // Tiny brass label
    ctx.fillStyle = 'rgba(243, 232, 210, 0.78)';
    ctx.font = 'bold 8px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(opts.label, 0, r + 10);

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
