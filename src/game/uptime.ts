/**
 * Uptime: keep a row of services online while incidents roll in.
 * An original side-scrolling shooter drawn in green vectors on a canvas.
 * Loaded only when the visitor runs ./defend.
 */

export interface GameResult {
  uptime: string;
  waves: number;
  score: number;
}

const WORLD = 4800;
const NAMES = ['auth', 'api', 'db', 'cache', 'queue', 'search', 'cdn', 'billing'];
const GREEN = '#00ff66';
const SOFT = '#9fe8b0';
const AMBER = '#ffd24a';
const RED = '#ff7a7a';

type Kind = 'bug' | 'leak' | 'swarm';
interface Enemy {
  kind: Kind;
  x: number;
  y: number;
  hp: number;
  r: number;
  target: number;
  age: number;
}
interface Shot {
  x: number;
  y: number;
  vx: number;
  life: number;
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

/** Shortest signed distance from a to b in the wrapping world. */
const gap = (a: number, b: number) => {
  let d = (b - a) % WORLD;
  if (d > WORLD / 2) d -= WORLD;
  if (d < -WORLD / 2) d += WORLD;
  return d;
};
const wrap = (x: number) => ((x % WORLD) + WORLD) % WORLD;
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

export function start(host: HTMLElement): Promise<GameResult> {
  const canvas = document.createElement('canvas');
  host.append(canvas);
  const g = canvas.getContext('2d')!;
  let w = 0;
  let h = 0;
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = host.clientWidth;
    h = host.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const ground = () => h - 64;
  const services = NAMES.map((name, i) => ({ name, x: (i + 0.5) * (WORLD / NAMES.length), health: 3, repair: 0 }));
  const stars = Array.from({ length: 90 }, () => ({ x: rand(0, WORLD), y: rand(0, 1), z: rand(0.2, 0.7) }));
  const player = { x: WORLD / 2, y: 200, vx: 0, vy: 0, dir: 1, lives: 3, safe: 0, cool: 0 };
  let enemies: Enemy[] = [];
  let shots: Shot[] = [];
  let sparks: Spark[] = [];
  let state: 'intro' | 'play' | 'over' = 'intro';
  let wave = 0;
  let toSpawn = 0;
  let spawnIn = 0;
  let banner = 0;
  let score = 0;
  let elapsed = 0;
  let up = 0;

  const keys = new Set<string>();
  const stick = { id: -1, ox: 0, oy: 0, dx: 0, dy: 0 };
  let fireTouch = -1;
  const touch = matchMedia('(pointer: coarse)').matches;

  const uptime = () => (elapsed ? ((up / elapsed) * 100).toFixed(2) : '100.00');
  const burst = (x: number, y: number, color: string, n = 12) => {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(40, 220);
      sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.3, 0.8), color });
    }
  };

  function nextWave(): void {
    wave++;
    toSpawn = 4 + wave * 2;
    spawnIn = 1.5;
    banner = 2.5;
  }

  function spawn(): void {
    const roll = Math.random();
    const kind: Kind = wave >= 3 && roll < 0.15 ? 'leak' : wave >= 2 && roll < 0.4 ? 'swarm' : 'bug';
    const alive = services.map((s, i) => (s.health > 0 ? i : -1)).filter((i) => i >= 0);
    const target = alive[(Math.random() * alive.length) | 0] ?? 0;
    const side = Math.random() < 0.5 ? -1 : 1;
    const x =
      kind === 'swarm' ? wrap(player.x + side * (w / 2 + rand(80, 400))) : wrap(services[target].x + rand(-500, 500));
    enemies.push({
      kind,
      x,
      y: kind === 'swarm' ? rand(60, ground() - 140) : -20,
      hp: kind === 'leak' ? 3 : 1,
      r: kind === 'leak' ? 14 : kind === 'swarm' ? 8 : 11,
      target,
      age: rand(0, 6),
    });
  }

  function hitPlayer(): void {
    if (player.safe > 0) return;
    player.lives--;
    player.safe = 2;
    burst(player.x, player.y, SOFT, 24);
    if (player.lives <= 0) state = 'over';
  }

  function update(dt: number): void {
    elapsed += dt;
    up += dt * (services.filter((s) => s.health > 0).length / services.length);
    banner -= dt;

    // Player
    const ax = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0) + stick.dx;
    const ay = (keys.has('ArrowDown') || keys.has('s') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') ? 1 : 0) + stick.dy;
    if (Math.abs(ax) > 0.15) player.dir = ax > 0 ? 1 : -1;
    player.vx += ax * 1400 * dt;
    player.vy += ay * 1400 * dt;
    player.vx *= 1 - 3 * dt;
    player.vy *= 1 - 5 * dt;
    player.x = wrap(player.x + player.vx * dt);
    player.y = Math.max(50, Math.min(ground() - 26, player.y + player.vy * dt));
    player.safe -= dt;
    player.cool -= dt;
    if ((keys.has(' ') || fireTouch >= 0) && player.cool <= 0) {
      shots.push({ x: player.x + player.dir * 16, y: player.y, vx: player.dir * 760 + player.vx, life: 0.75 });
      player.cool = 0.16;
    }

    // Patching: hover low over a hurt service to restore it.
    for (const s of services) {
      const near = Math.abs(gap(player.x, s.x)) < 46 && player.y > ground() - 100;
      if (near && s.health < 3) {
        s.repair += dt;
        if (s.repair > (s.health === 0 ? 3 : 1.5)) {
          s.health++;
          s.repair = 0;
          score += 50;
          burst(s.x, ground() - 10, GREEN, 8);
        }
      } else s.repair = 0;
    }

    // Spawning
    spawnIn -= dt;
    if (toSpawn > 0 && spawnIn <= 0) {
      spawn();
      toSpawn--;
      spawnIn = Math.max(0.35, 1.1 - wave * 0.06);
    }
    if (toSpawn === 0 && enemies.length === 0) {
      score += Math.round(500 * (up / elapsed));
      nextWave();
    }

    // Enemies
    for (const e of enemies) {
      e.age += dt;
      if (e.kind === 'swarm') {
        const dx = gap(e.x, player.x);
        const dy = player.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const speed = 150 + wave * 8;
        e.x = wrap(e.x + (dx / d) * speed * dt);
        e.y += (dy / d) * speed * dt + Math.sin(e.age * 6) * 40 * dt;
      } else {
        if (services[e.target].health === 0) {
          const alive = services.findIndex((s) => s.health > 0);
          if (alive >= 0) e.target = alive;
        }
        const dx = gap(e.x, services[e.target].x);
        e.x = wrap(e.x + Math.sign(dx) * Math.min(Math.abs(dx), 70 * dt) + Math.sin(e.age * 3) * 50 * dt);
        e.y += (e.kind === 'leak' ? 20 : 42 + wave * 4) * dt;
        if (e.kind === 'leak') e.r = Math.min(30, e.r + 3 * dt);
        if (e.y >= ground() - 14) {
          const s = services[e.target];
          if (Math.abs(dx) < 60) {
            s.health = Math.max(0, s.health - (e.kind === 'leak' ? 2 : 1));
            burst(s.x, ground() - 10, s.health ? AMBER : RED, 16);
          }
          e.hp = 0;
        }
      }
      if (e.hp > 0 && Math.abs(gap(e.x, player.x)) < e.r + 10 && Math.abs(e.y - player.y) < e.r + 8) {
        e.hp = 0;
        burst(e.x, e.y, GREEN);
        hitPlayer();
      }
    }

    // Shots
    for (const s of shots) {
      s.x = wrap(s.x + s.vx * dt);
      s.life -= dt;
      for (const e of enemies) {
        if (e.hp > 0 && Math.abs(gap(s.x, e.x)) < e.r + 6 && Math.abs(s.y - e.y) < e.r + 6) {
          s.life = 0;
          e.hp--;
          burst(e.x, e.y, GREEN, e.hp ? 4 : 14);
          if (e.hp === 0) score += e.kind === 'leak' ? 300 : e.kind === 'swarm' ? 150 : 100;
          break;
        }
      }
    }
    shots = shots.filter((s) => s.life > 0);
    enemies = enemies.filter((e) => e.hp > 0);
    for (const p of sparks) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    sparks = sparks.filter((p) => p.life > 0);

    if (services.every((s) => s.health === 0)) state = 'over';
  }

  /** World x to screen x, with the camera centered on the player. */
  const sx = (x: number) => w / 2 + gap(player.x, x);

  function text(s: string, x: number, y: number, color = SOFT, size = 14, align: CanvasTextAlign = 'left'): void {
    g.fillStyle = color;
    g.font = `${size}px 'JetBrains Mono', ui-monospace, monospace`;
    g.textAlign = align;
    g.fillText(s, x, y);
  }

  function draw(): void {
    g.fillStyle = '#0a0a0a';
    g.fillRect(0, 0, w, h);
    g.lineWidth = 1.5;

    for (const s of stars) {
      const x = w / 2 + gap(player.x * s.z, s.x);
      g.fillStyle = `rgba(159,232,176,${s.z * 0.6})`;
      g.fillRect(((x % w) + w) % w, 40 + s.y * (ground() - 80), 1.5, 1.5);
    }

    g.strokeStyle = '#1d3a26';
    g.beginPath();
    g.moveTo(0, ground() + 14);
    g.lineTo(w, ground() + 14);
    g.stroke();

    for (const s of services) {
      const x = sx(s.x);
      if (x < -80 || x > w + 80) continue;
      const color = s.health === 3 ? GREEN : s.health > 0 ? AMBER : RED;
      g.strokeStyle = color;
      g.strokeRect(x - 38, ground() - 14, 76, 28);
      for (let i = 0; i < 3; i++) {
        g.fillStyle = i < s.health ? color : '#1d3a26';
        g.fillRect(x - 30 + i * 9, ground() - 8, 6, 4);
      }
      text(s.health ? s.name : s.name + ' DOWN', x, ground() + 8, color, 12, 'center');
      if (s.repair > 0) {
        g.strokeStyle = GREEN;
        g.beginPath();
        g.arc(x, ground() - 34, 10, -Math.PI / 2, -Math.PI / 2 + (s.repair / (s.health === 0 ? 3 : 1.5)) * Math.PI * 2);
        g.stroke();
        text('patching', x, ground() - 50, GREEN, 11, 'center');
      }
    }

    for (const e of enemies) {
      const x = sx(e.x);
      g.strokeStyle = e.kind === 'leak' ? AMBER : GREEN;
      g.beginPath();
      if (e.kind === 'bug') {
        // A six-legged bug.
        g.ellipse(x, e.y, e.r * 0.7, e.r, 0, 0, Math.PI * 2);
        for (const side of [-1, 1])
          for (const dy of [-5, 0, 5]) {
            g.moveTo(x + side * e.r * 0.7, e.y + dy);
            g.lineTo(x + side * (e.r + 6), e.y + dy + Math.sin(e.age * 10 + dy) * 3);
          }
      } else if (e.kind === 'leak') {
        // A growing blob.
        for (let a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 8) {
          const r = e.r + Math.sin(a * 3 + e.age * 2) * 3;
          g.lineTo(x + Math.cos(a) * r, e.y + Math.sin(a) * r);
        }
      } else {
        // A packet dart.
        const d = Math.sign(gap(e.x, player.x)) || 1;
        g.moveTo(x + d * e.r, e.y);
        g.lineTo(x - d * e.r, e.y - 5);
        g.lineTo(x - d * e.r * 0.4, e.y);
        g.lineTo(x - d * e.r, e.y + 5);
        g.closePath();
      }
      g.stroke();
    }

    g.strokeStyle = SOFT;
    for (const s of shots) {
      const x = sx(s.x);
      g.beginPath();
      g.moveTo(x, s.y);
      g.lineTo(x - Math.sign(s.vx) * 14, s.y);
      g.stroke();
    }
    for (const p of sparks) {
      g.fillStyle = p.color;
      g.globalAlpha = Math.max(0, p.life * 1.5);
      g.fillRect(sx(p.x), p.y, 2, 2);
    }
    g.globalAlpha = 1;

    if (state !== 'over' && (player.safe <= 0 || Math.floor(player.safe * 10) % 2)) {
      const d = player.dir;
      g.strokeStyle = GREEN;
      g.beginPath();
      g.moveTo(w / 2 + d * 18, player.y);
      g.lineTo(w / 2 - d * 14, player.y - 9);
      g.lineTo(w / 2 - d * 8, player.y);
      g.lineTo(w / 2 - d * 14, player.y + 9);
      g.closePath();
      g.stroke();
    }

    // Status page
    text(`UPTIME ${uptime()}%`, 12, 22, GREEN, 14);
    text(`score ${score}   lives ${'^'.repeat(Math.max(player.lives, 0))}   incident #${wave}`, 12, 40, SOFT, 12);
    text(touch ? '[x]' : 'esc to quit', w - 12, 22, '#6a9a78', 12, 'right');
    services.forEach((s, i) => {
      const color = s.health === 3 ? GREEN : s.health > 0 ? AMBER : RED;
      text(s.name, w - 12 - (services.length - 1 - i) * 62, 40, color, 11, 'right');
    });

    if (state === 'play' && banner > 0) {
      const sev = wave >= 7 ? 'SEV1' : wave >= 4 ? 'SEV2' : 'SEV3';
      text(`INCIDENT #${wave} (${sev})`, w / 2, h * 0.3, GREEN, 20, 'center');
    }
    if (state === 'intro') {
      text('UPTIME', w / 2, h * 0.3, GREEN, 36, 'center');
      const lines = touch
        ? ['Drag on the left to fly. Hold the right to fire.', 'Hover low over a hurt service to patch it.', 'Tap to start.']
        : ['Arrows or WASD to fly. Space to fire.', 'Hover low over a hurt service to patch it.', 'Press any key to start.'];
      lines.forEach((l, i) => text(l, w / 2, h * 0.3 + 44 + i * 24, SOFT, 14, 'center'));
    }
    if (state === 'over') {
      text('POSTMORTEM', w / 2, h * 0.3, RED, 30, 'center');
      text(`uptime ${uptime()}%   incidents ${wave}   score ${score}`, w / 2, h * 0.3 + 40, SOFT, 14, 'center');
      text(touch ? 'Tap to exit.' : 'Press any key to exit.', w / 2, h * 0.3 + 70, '#6a9a78', 14, 'center');
    }
  }

  return new Promise((resolve) => {
    let frame = 0;
    let last = performance.now();
    let overAt = 0;

    const finish = () => {
      cancelAnimationFrame(frame);
      removeEventListener('keydown', onKey, true);
      removeEventListener('keyup', onKeyUp, true);
      removeEventListener('resize', resize);
      canvas.remove();
      resolve({ uptime: uptime(), waves: wave, score });
    };
    const advance = () => {
      if (state === 'intro') {
        state = 'play';
        nextWave();
      } else if (state === 'over' && performance.now() - overAt > 600) finish();
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === 'q') return finish();
      keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
      advance();
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);

    canvas.addEventListener('pointerdown', (e) => {
      if (e.clientX > w - 60 && e.clientY < 44) return finish();
      advance();
      canvas.setPointerCapture(e.pointerId);
      if (e.clientX < w / 2 && stick.id < 0) Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY });
      else if (fireTouch < 0) fireTouch = e.pointerId;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stick.id) return;
      stick.dx = Math.max(-1, Math.min(1, (e.clientX - stick.ox) / 50));
      stick.dy = Math.max(-1, Math.min(1, (e.clientY - stick.oy) / 50));
    });
    const release = (e: PointerEvent) => {
      if (e.pointerId === stick.id) Object.assign(stick, { id: -1, dx: 0, dy: 0 });
      if (e.pointerId === fireTouch) fireTouch = -1;
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    addEventListener('keydown', onKey, true);
    addEventListener('keyup', onKeyUp, true);
    addEventListener('resize', resize);

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (state === 'play') {
        update(dt);
        if ((state as string) !== 'play') overAt = now;
      }
      draw();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
  });
}
