import { memo, useEffect, useRef } from 'react';
import { atmosphere } from './gravity.js';

// Cache diffuse light and the shadow separately from moving plasma and dust.
// Neither canvas receives a shift, event or timestamp.
function expose(canvas: HTMLCanvasElement, light: boolean) {
  const scale = light ? 1 : 2;
  canvas.width = 760 * scale;
  canvas.height = 370 * scale;
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  c.translate(380, 206);
  let seed = 117;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tau = Math.PI * 2;
  const haze = (x: number, y: number, rx: number, ry: number, color: string) => {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(1, 'transparent');
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  };
  haze(0, -20, 355, 188, '#16415c');
  haze(-60, -15, 204, 160, '#207e77');
  c.fillStyle = '#dcffff';
  for (let i = 0; i < (light ? 160 : 540); i++) {
    const size = 0.3 + random() ** 5 * 1.25;
    c.globalAlpha = random() ** 2 * 0.85;
    c.fillRect(random() * 740 - 370, random() * 360 - 200, size, size);
  }
  c.globalAlpha = 1;
  c.rotate(-0.153);
  c.globalCompositeOperation = 'lighter';
  haze(-94, -6, 266, 42, '#36ad96');
  haze(115, 2, 233, 28, '#236789');
  haze(-84, -48, 109, 95, '#267368');
  haze(-140, 5, 164, 21, '#469b82');
  const spectrum = c.createLinearGradient(-317, 0, 320, 0);
  for (const [x, color] of [[0,'#22455200'],[0.18,'#4aeeb9'],[0.36,'#f1fffc'],[0.58,'#6ce9dc'],[0.76,'#58a2bb'],[1,'#2d729400']] as const) {
    spectrum.addColorStop(x, color);
  }
  c.strokeStyle = spectrum;
  // Far side: the secondary image folds under the shadow, the primary
  // bends sharply over it. Variable impact parameters separate the filaments.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < (light ? 45 : 230); i++) {
      const f = random() ** 2;
      const r = 86 + f * (sign < 0 ? 52 : 18);
      const y = sign * r;
      const edge = sign * (2 + f * 12);
      c.lineWidth = 0.25 + random() * (i % 9 ? 1.1 : 13);
      c.globalAlpha = (0.015 + random() * 0.16) * (1 - f) * (sign < 0 ? 1 : 0.53) * (light ? 4 : 0.77);
      c.beginPath();
      c.moveTo(-315, edge);
      c.bezierCurveTo(-r * 0.54, edge, -r * 1.41, y, 0, y);
      c.bezierCurveTo(r * 1.29, y, r * 0.49, edge, 322, edge);
      c.stroke();
    }
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  const voidLight = c.createRadialGradient(0, 0, 0, 0, 0, 91);
  for (const [stop, color] of [[0,'#000104'],[0.78,'#010206'],[0.87,'#041018'],[0.91,'#163738'],[0.933,'#a4f8e6'],[0.943,'#266463'],[1,'#09263300']] as const) {
    voidLight.addColorStop(stop, color);
  }
  c.fillStyle = voidLight;
  c.beginPath();
  c.arc(0, 0, 91, 0, tau);
  c.fill();
  // Near side: foreshortened, sheared bands crossing in front of the void.
  c.globalCompositeOperation = 'lighter';
  haze(-112, 16, 145, 22, '#5accaa');
  haze(24, 24, 225, 20, '#277280');
  for (let i = 0; i < (light ? 100 : 600); i++) {
    const f = random() ** 1.6;
    const radius = 132 + f * 199;
    const height = 12 + f * 46 + random() * 3;
    const start = random() * 2.9;
    c.lineWidth = i % 8 ? 0.25 + random() * 1.2 : 5;
    c.globalAlpha = (0.03 + random() * 0.37) * (1 - f) ** 2 * (light ? 3 : 0.68);
    c.beginPath();
    c.ellipse(0, 0, radius, height, 0, start, Math.min(Math.PI, start + 0.12 + random() * 1.65));
    c.stroke();
  }
  c.fillStyle = '#dcfff9';
  for (let i = 0; i < (light ? 300 : 2300); i++) {
    const a = random() * Math.PI;
    const f = random();
    const x = (122 + 204 * f) * Math.cos(a);
    const y = (14 + 45 * f) * Math.sin(a) + (random() - 0.56) * 68 * random() ** 2;
    c.globalAlpha = random() * (1 - f) * 0.78;
    if (Math.abs(x) > 85 || y > 9) c.fillRect(x, y, 0.4 + random() * 1.6, 0.6);
  }
}

export const Singularity = memo(function Singularity({ light, paused }: { light: boolean; paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLCanvasElement>(null);
  const simulation = useRef<ReturnType<typeof atmosphere> | null>(null);
  useEffect(() => {
    const canvas = ref.current!;
    if (!window.CanvasRenderingContext2D) return;
    const paint = () => {
      if (document.hidden) return;
      expose(canvas, light);
      document.removeEventListener('visibilitychange', paint);
    };
    document.addEventListener('visibilitychange', paint);
    paint();
    return () => document.removeEventListener('visibilitychange', paint);
  }, [light]);
  useEffect(() => {
    if (light || !window.CanvasRenderingContext2D || !window.matchMedia) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    function sync() {
      const run = !paused && !document.hidden && !reduced.matches;
      if (run) simulation.current ??= atmosphere(field.current!);
      simulation.current?.run(run);
    }
    reduced.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      simulation.current?.run(false);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [light, paused]);
  useEffect(() => () => {
    simulation.current?.dispose();
    simulation.current = null;
  }, [light]);
  return <>
    <canvas ref={ref} className="singularity" aria-hidden="true" />
    {!light && <canvas ref={field} className="singularity gravity-field" aria-hidden="true" />}
  </>;
});
