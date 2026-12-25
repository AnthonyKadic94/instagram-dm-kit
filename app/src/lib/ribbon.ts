/**
 * A strip of paper that winds down around an invisible cone, drawn as a real 3D shape: every small piece gets its light
 * from the way it is turned. No 3D library, just a canvas.
 */
type Rgb = [number, number, number];

export const BAND = 60; // height of the paper
export const STEP = 100; // one full turn down
const TOP = 16; // room above the first turn
const TURN = Math.PI * 2;
const PIECES = 150; // per turn
const LEVEL = 1.05; // the front hangs almost level, the paper drops while it runs around the back
const TILT = 0.17; // we look at it slightly from above
const FROM = -Math.PI / 2 + 0.02; // it starts at the left side
const LIGHT = [-0.5, 0.866]; // from the left, in front

const end = (stages: number) => (stages - 1) * TURN + Math.PI / 2;
/** Middle of the front of a stage. */
export const middle = (stage: number) => TOP + stage * STEP + BAND / 2 + 10;
export const ribbonHeight = (stages: number) => TOP + (stages - 1) * STEP + BAND + 44;
/** How far the paper has run (0 to 1) when it reaches the front of this stage; half stages are behind the cone. */
export const reach = (stage: number, stages: number) => Math.max(0, (stage * TURN - 1 - FROM) / (end(stages) - FROM));

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
/** light 1 = the colour itself; lower = in the shade (a little warmer, as with paper); shine adds white. */
const lit = (c: Rgb, light: number, shine = 0, pale = 0, card: Rgb = [255, 255, 255]) =>
  `rgb(${c.map((v, i) => {
    const seen = Math.min(255, v * Math.pow(light, [0.7, 0.98, 1.2][i]) * (1 - shine) + 255 * shine);
    return Math.round(seen + (card[i] - seen) * pale);
  }).join(",")})`;
/**
 * levels: how much each stage stands out (0 to 1). dim: how far the rest has faded towards the colour of the card (0 to 1);
 * it is separate from the levels, so the rest stays faded while one stage takes over from another.
 */
export type Focus = { levels: number[]; dim: number; card: string };

/** shown: 0 to 1 = how much paper has run down. sheen: 0 to 1 = a light that glides down once, or null. */
export function drawRibbon(ctx: CanvasRenderingContext2D, width: number, colors: string[], shown: number, sheen: number | null, focus?: Focus) {
  const stages = colors.length;
  const palette = colors.map(rgb);
  const height = ribbonHeight(stages);
  const last = end(stages);
  const tip = FROM + (last - FROM) * shown;
  const wide = width / 2 - 7;
  const drop = stages * STEP;

  const place = (a: number, down: number) => {
    const y = (STEP / TURN) * (a - LEVEL * Math.sin(a)) + down;
    const loose = 1 + 0.13 * Math.exp((a - tip) / 0.8) * (1 - smooth((shown - 0.85) / 0.15)); // the running end is still loose
    const r = Math.max(6, wide * (1 - 0.68 * clamp(y / drop))) * loose;
    return [width / 2 + r * Math.sin(a), TOP + y + TILT * r * Math.cos(a)];
  };
  // The last piece hangs down in a point.
  const tall = (a: number) => {
    const into = smooth((a - (last - Math.PI * 1.7)) / (Math.PI * 0.7));
    const across = clamp((a - (last - Math.PI)) / Math.PI);
    return BAND + into * (20 - 42 * across);
  };
  const colorAt = (a: number): Rgb => {
    const turn = a / TURN;
    const i = Math.max(0, Math.min(stages - 1, Math.floor(turn + 0.25)));
    const mix = smooth((turn - i - 0.27) / 0.46); // changes only while it runs around the back
    const [from, to] = [palette[i], palette[Math.min(stages - 1, i + 1)]];
    return from.map((v, k) => v + (to[k] - v) * mix) as Rgb;
  };

  const dim = focus?.dim ?? 0;
  const card = rgb(focus?.card || "#ffffff");
  // The front of a stage and a bit of the paper that runs around the back on both sides.
  const near = (a: number) => (focus ? Math.max(...focus.levels.map((l, i) => l * (1 - smooth((Math.abs(a / TURN - i) - 0.3) / 0.2)))) : 0);

  ctx.clearRect(0, 0, width, height);
  if (shown <= 0) return;

  // Soft shadow on the ground
  ctx.save();
  ctx.translate(width / 2, height - 7);
  ctx.scale(1, 0.13);
  const ground = ctx.createRadialGradient(0, 0, 0, 0, 0, wide * 0.62);
  ground.addColorStop(0, `rgba(20,21,23,${0.24 * smooth((shown - 0.5) / 0.5)})`);
  ground.addColorStop(1, "rgba(20,21,23,0)");
  ctx.fillStyle = ground;
  ctx.fillRect(-wide, -wide, wide * 2, wide * 2);
  ctx.restore();

  const size = TURN / PIECES;
  const piece = (a: number, front: boolean) => {
    const b = Math.min(tip, a + size * 1.7); // overlaps the next one, so no gaps show
    if (b <= a) return;
    const [x1, y1] = place(a, 0);
    const [x2, y2] = place(b, 0);
    const [x3, y3] = place(b, tall(b));
    const [x4, y4] = place(a, tall(a));
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    const color = colorAt(a);
    const glide = sheen === null ? 0 : 0.34 * Math.exp(-(((a - FROM - (last - FROM + 2) * sheen) / 0.55) ** 2));
    const chosen = near(a);
    const pale = 0.58 * Math.max(0, dim - chosen);
    const paint = ctx.createLinearGradient(0, y1, 0, y4);
    if (front) {
      const face = Math.max(0, sin * LIGHT[0] + cos * LIGHT[1]);
      const light = 0.64 + 0.4 * face;
      const shine = 0.3 * face ** 14 + glide + 0.07 * chosen;
      paint.addColorStop(0, lit(color, light * 1.03, shine, pale, card));
      paint.addColorStop(0.55, lit(color, light, shine * 0.8, pale, card));
      paint.addColorStop(1, lit(color, light * 0.91, shine * 0.4, pale, card));
    } else {
      // The inside: in the shade, darkest right under the paper in front of it.
      const face = Math.max(0, -sin * LIGHT[0] - cos * LIGHT[1]);
      const side = Math.abs(sin) ** 3;
      const light = 0.55 + 0.12 * face + 0.16 * side;
      const above = Math.round(a / TURN - 0.5) * TURN + Math.PI - (((a % TURN) + TURN) % TURN); // same spot on the front, one layer nearer
      const edge = place(above, tall(above))[1];
      const at = clamp((edge - y1) / (y4 - y1));
      paint.addColorStop(0, lit(color, light * 0.74, 0, pale, card));
      paint.addColorStop(at, lit(color, light * 0.74, 0, pale, card));
      paint.addColorStop(clamp(at + 0.42), lit(color, light * 1.16, glide * 0.5 + 0.06 * chosen, pale, card));
      paint.addColorStop(1, lit(color, light * 1.2, glide * 0.5 + 0.06 * chosen, pale, card));
    }
    ctx.fillStyle = paint;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.fill();
    // The cut edge of the paper catches a little light
    ctx.strokeStyle = front ? "rgba(255,255,255,0.4)" : "rgba(255,255,255,0.14)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  for (const front of [false, true]) for (let a = FROM; a < tip; a += size) if (Math.cos(a) > 0 === front) piece(a, front);
}
