// Decorative light only. All coordinates are in the tilted 760 × 370 sky,
// never in the journal's coordinate system. One pool survives every frame.
const tau = 2 * Math.PI;
const horizon = 84;
const saturate = (n: number) => Math.max(0, Math.min(1, n));
type Context = CanvasRenderingContext2D;

function grain() {
  const depth = Math.random();
  return {
    radius: 312 + Math.random() * 65, angle: Math.random() * tau,
    tilt: 0.43 + depth * 0.39, speed: 0.7 + Math.random() * 0.7,
    size: 0.46 + depth ** 3 * 1.04, alpha: 0.2 + 0.63 * depth,
  };
}

function infall(c: Context, p: ReturnType<typeof grain>, dt: number, fade: number) {
  // Accelerate both inward drift and angular velocity. Projecting a slightly
  // inclined orbit also lets grains disappear behind the shadow and re-emerge.
  const gravity = (175 / p.radius) ** 1.5 * p.speed;
  const radial = 12 * gravity;
  if (p.radius - dt * radial < horizon - 3) {
    p.radius = 345 + Math.random() * 30;
    p.angle = Math.random() * tau;
    return;
  }
  p.radius -= dt * radial;
  p.angle += dt * gravity * 0.43;
  const x = Math.cos(p.angle) * p.radius;
  const y = Math.sin(p.angle) * p.radius * p.tilt;
  const edge = Math.sqrt(x*x + y*y) - horizon;
  if (edge < 0) return;
  const light = p.alpha * fade * saturate(edge / 20) * saturate((340 - p.radius) / 65);
  const exposure = (0.024 + p.size * 0.022) * gravity;
  const tail = p.angle - exposure * 0.43;
  const outer = p.radius + 12 * exposure;
  c.globalAlpha = light * 0.56;
  c.lineWidth = p.size * 0.7;
  c.beginPath();
  c.moveTo(Math.cos(tail) * outer, Math.sin(tail) * outer * p.tilt);
  c.lineTo(x, y);
  c.stroke();
  c.globalAlpha = light;
  c.fillRect(x - p.size/2, y - p.size/2, p.size, p.size);
}

// The far disk has two lensed images. Trace short moving sections of the
// same two cubic curves that define the painted silhouette, not a rotating halo.
function filament(c: Context, phase: number, radius: number, sign: number, length: number, time: number) {
  const edge = 2 + 0.22 * (radius - 86);
  c.beginPath();
  for (let i = 0; i <= 8; i++) {
    const t = phase + i * length / 8;
    const u = Math.abs(t);
    const v = 1 - u;
    const side = t < 0 ? -1 : 1;
    const x = 3 * u * v * radius * (side < 0 ? 1.41 * v + 0.54 * u : 1.29 * v + 0.49 * u) + 318 * u ** 3;
    const y = radius * v * v * (1 + 2 * u) + edge * u * u * (3 - 2 * u);
    c.lineTo(side * x, sign * y + 0.85 * Math.sin(13 * t + time));
  }
  c.stroke();
}

function stream(i: number) {
  const f = Math.random() ** 1.55;
  const radius = 120 + 185 * f;
  return {
    f, radius, angle: Math.random() * tau, sign: i % 3 ? -1 : 1,
    rate: (130 / radius) ** 1.5 * (0.58 + Math.random() * 0.4),
    width: 0.42 + Math.random() ** 4 * 2.45, length: 0.035 + Math.random() ** 2 * 0.42,
    color: ['#ddfffa', '#86ffdf', '#09262f', '#f0ffff', '#5adfcd'][i % 5]!,
  };
}

function plasma(c: Context, s: ReturnType<typeof stream>, dt: number, time: number, fade: number) {
  const wobble = Math.sin(s.radius + time * 0.91);
  s.angle = (s.angle + s.rate * dt * (1 + 0.05 * wobble)) % tau;
  const a = s.angle;
  // Darker lanes carve out texture without cutting black bars in the hot core.
  const strength = fade * (0.65 + 0.25 * wobble) * (1 - 0.57 * s.f) * (s.color === '#09262f' ? 0.38 : 1);
  c.strokeStyle = s.color;
  c.lineWidth = s.width;
  if (a > Math.PI) {
    const phase = (a - Math.PI) * 2 / Math.PI - 1;
    const r = 87 + s.f * (s.sign < 0 ? 50 : 18);
    c.globalAlpha = strength * saturate((1 - Math.abs(phase)) * 5) * (s.sign < 0 ? 0.84 : 0.6);
    filament(c, phase, r, s.sign, Math.min(1 - phase, s.length * 0.54), time + s.radius);
    return;
  }
  // Front image crosses the shadow only in the narrow foreshortened belt.
  const intensity = strength * saturate(Math.sin(a) * 5);
  // A narrow bright leading edge stretches into a dimmer turbulent tail.
  const step = Math.min(a, s.length) / 8;
  for (let band = 0; band < 3; band++) {
    c.globalAlpha = intensity * (1 - 0.39 * band);
    c.lineWidth = s.width * (1 - 0.21 * band);
    c.beginPath();
    const start = band * band;
    for (let i = start; i <= Math.min(8, (band + 1) ** 2); i++) {
      const t = a - i * step;
      const shear = 1.6 * Math.sin(t * 7 - time * s.rate + s.radius) + wobble;
      c.lineTo(s.radius * Math.cos(t), (13 + 45 * s.f + shear) * Math.sin(t));
    }
    c.stroke();
  }
}

export function atmosphere(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!;
  const dust = Array.from({ length: 450 }, () => {
    const p = grain();
    p.radius = horizon + Math.random() * (p.radius - horizon);
    return p;
  });
  const disk = Array.from({ length: 280 }, (_, i) => stream(i));
  const scale = Math.min(2, Math.max(1, window.devicePixelRatio * canvas.clientWidth / 760));
  canvas.width = Math.round(760 * scale);
  canvas.height = Math.round(370 * scale);
  c.lineCap = 'round';
  let time = 0;
  let density = canvas.clientWidth < 550 ? 0.6 : 1;
  let target = density;
  let average = 16.67;
  let frames = 0;
  let x = 0, y = 0, aimX = 0, aimY = 0;
  const sky = canvas.parentElement!;
  function point(e: PointerEvent) {
    const bounds = sky.getBoundingClientRect();
    aimX = 8 * ((e.clientX - bounds.left) / bounds.width - 0.5);
    aimY = 5 * ((e.clientY - bounds.top) / bounds.height - 0.5);
  }
  function center() { aimX = aimY = 0; }
  sky.addEventListener('pointermove', point);
  sky.addEventListener('pointerleave', center);
  let frame = 0;
  let last = 0;
  let due = 0;
  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    if (now < due - 1) return;
    due = Math.max(due + 1000/60, now + 8);
    const ms = last ? Math.min(64, now - last) : 16.67;
    last = now;
    average += (ms - average) * 0.08;
    if (++frames % 45 === 0) {
      if (average > 21) target = Math.max(0.32, target - 0.18);
      else if (average < 17.8) target = Math.min(canvas.clientWidth < 550 ? 0.6 : 1, target + 0.05);
    }
    density += (target - density) * 0.055;
    // Slow only the dust and plasma, not pointer response or replay timing.
    const seconds = ms / 1000;
    const dt = seconds * 0.7;
    time += dt;
    x += (aimX - x) * seconds * 5;
    y += (aimY - y) * seconds * 5;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, 760, 370);
    c.translate(380 + x, 206 + y);
    c.rotate(-0.153);
    c.strokeStyle = '#9bfce0';
    c.fillStyle = '#eeffff';
    const stars = dust.length * density;
    for (let i = 0; i < stars; i++) infall(c, dust[i]!, dt, saturate((stars - i) / 16));
    // Extra lanes fade in and out gradually as rendering capacity changes.
    c.translate(-x * 0.68, -y * 0.68);
    const lanes = disk.length * (0.4 + density * 0.6);
    for (let i = 0; i < lanes; i++) plasma(c, disk[i]!, dt, time, saturate((lanes - i) / 12));
  }
  return {
    run(enabled: boolean) {
      cancelAnimationFrame(frame);
      last = due = 0;
      if (enabled) frame = requestAnimationFrame(draw);
    },
    dispose() {
      cancelAnimationFrame(frame);
      sky.removeEventListener('pointermove', point);
      sky.removeEventListener('pointerleave', center);
    },
  };
}
