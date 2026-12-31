// Backgrounds drawn on a canvas: stars, particles and fluid.
import { hear } from '../visuals/hear';
import { frames } from '../visuals/frames';
import type { Backdrop } from './theme';

export type SceneKind = 'stars' | 'particles' | 'fluid';
export const isScene = (kind: string): kind is SceneKind => kind === 'stars' || kind === 'particles' || kind === 'fluid';

/** `bass` is 0 to 1, already scaled by how strongly the background should react. */
type Paint = (w: number, h: number, b: Backdrop, seconds: number, bass: number) => void;

/**
 * `now` gives the latest settings, so sliders work live. With `still`, one picture is
 * drawn and nothing runs after that.
 */
export function startScene(canvas: HTMLCanvasElement, kind: SceneKind, now: () => Backdrop, still: () => boolean, signal: AbortSignal): void {
  // These are soft shapes, so fewer pixels look the same and cost far less.
  const scale = kind === 'fluid' ? 0.2 : 1;
  const paint = kind === 'fluid' ? fluid(canvas) : kind === 'stars' ? stars(canvas) : particles(canvas);
  if (!paint) throw new Error('This PC’s graphics can’t draw that backdrop. Pick another one.');
  let listening: AbortController | null = null;
  let listen: ReturnType<typeof hear> | null = null;
  signal.addEventListener('abort', () => listening?.abort());
  let drawn = '';
  frames(() => 30, (seconds) => {
    const b = now();
    const frozen = still();
    // Like every backdrop, it waits while you use another app.
    if (!frozen && drawn && !document.hasFocus()) return;
    const [w, h] = [Math.round(innerWidth * scale), Math.round(innerHeight * scale)];
    const state = frozen || !b.speed ? `${w} ${h} ${b.colors.join()} ${frozen}` : '';
    const react = !frozen && b.react > 0;
    if (react !== !!listening) {
      listening?.abort();
      listening = react ? new AbortController() : null;
      listen = listening && hear(listening.signal);
    }
    const sound = listen?.(seconds, 0.7);
    if (state && state === drawn && !(sound && !sound.still)) return;
    drawn = state || 'moving';
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    paint(w, h, b, frozen ? 0 : (seconds * b.speed) / 30, ((sound?.bass ?? 0) * b.react) / 100);
  }, signal);
}

function stars(canvas: HTMLCanvasElement): Paint {
  const g = canvas.getContext('2d')!;
  const all = Array.from({ length: 420 }, () => ({ a: Math.random() * 6.283, r: Math.random(), z: 0.15 + Math.random() * 0.85, c: Math.floor(Math.random() * 3), glow: Math.random() * 6.283 }));
  let time = 0;
  return (w, h, b, seconds, bass) => {
    time += seconds * (1 + bass * 3);
    g.clearRect(0, 0, w, h);
    const far = Math.hypot(w, h) * 0.62;
    // Two faint clouds of colour behind a slowly turning field.
    for (const [i, x, y] of [[0, 0.3, 0.35], [1, 0.75, 0.7]] as const) {
      const cloud = g.createRadialGradient(w * x, h * y, 0, w * x, h * y, far * 0.75);
      cloud.addColorStop(0, `${b.colors[i]}${Math.round(90 + bass * 90).toString(16)}`);
      cloud.addColorStop(1, `${b.colors[i]}00`);
      g.fillStyle = cloud;
      g.fillRect(0, 0, w, h);
    }
    for (const s of all) {
      const angle = s.a + time * 0.012 * s.z;
      const r = Math.sqrt(s.r) * far;
      const size = s.z * 1.5 * (1 + bass * 1.2);
      g.globalAlpha = s.z * (0.55 + 0.35 * Math.sin(time * 0.9 + s.glow));
      g.fillStyle = s.z > 0.85 ? b.colors[s.c]! : '#ffffff';
      g.beginPath();
      g.arc(w / 2 + Math.cos(angle) * r, h / 2 + Math.sin(angle) * r, size, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  };
}

function particles(canvas: HTMLCanvasElement): Paint {
  const g = canvas.getContext('2d')!;
  const all = Array.from({ length: 64 }, (_, i) => ({ x: Math.random(), y: Math.random(), size: 0.3 + Math.random() ** 2, sway: Math.random() * 6.283, c: i % 3 }));
  let time = 0;
  return (w, h, b, seconds, bass) => {
    time += seconds;
    g.clearRect(0, 0, w, h);
    for (const p of all) {
      p.y -= seconds * 0.018 * (0.5 + p.size) * (1 + bass * 4);
      if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
      const r = p.size * Math.min(w, h) * 0.018 * (1 + bass * 0.9);
      g.globalAlpha = 0.25 + 0.45 * (1 - Math.min(1, p.size));
      g.fillStyle = b.colors[p.c]!;
      g.beginPath();
      g.arc((p.x + Math.sin(time * 0.25 + p.sway) * 0.025) * w, p.y * h, r, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  };
}

const VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
const FRAGMENT = `precision mediump float;
uniform vec2 size; uniform float t, bass; uniform vec3 a, b, c;
void main() {
  vec2 p = (gl_FragCoord.xy * 2. - size) / min(size.x, size.y);
  for (float i = 1.; i < 5.; i++) {
    p.x += .55 / i * sin(i * 1.7 * p.y + t * .5 + i);
    p.y += .55 / i * cos(i * 1.5 * p.x + t * .4 + bass);
  }
  float x = .5 + .5 * sin(p.x * 1.4 + t * .2), y = .5 + .5 * cos(p.y * 1.4 - t * .15);
  vec3 colour = mix(mix(a, b, x), c, y * y * .8);
  gl_FragColor = vec4(colour * (.42 + .38 * x * y + bass * .4), 1.);
}`;

function fluid(canvas: HTMLCanvasElement): Paint | null {
  const gl = canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const [size, t, bassAt, a, b, c] = ['size', 't', 'bass', 'a', 'b', 'c'].map(at);
  let time = 40;
  return (w, h, look, seconds, bass) => {
    time += seconds * (0.6 + bass);
    gl.viewport(0, 0, w, h);
    gl.uniform2f(size!, w, h);
    gl.uniform1f(t!, time);
    gl.uniform1f(bassAt!, bass);
    [a, b, c].forEach((where, i) => {
      const hex = look.colors[i]!;
      const [r, g, bl] = [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16) / 255);
      gl.uniform3f(where!, r!, g!, bl!);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
