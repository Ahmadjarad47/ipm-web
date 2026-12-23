/** Geometry of the donut charts, in a 42x42 viewBox centred on 21,21. */
const CENTRE = 21;
const OUTER = 18.9;
const INNER = 12.9;
/** Half the stroke that rounds the corners (`stroke-width: 2.2`), and the gap left between two slices. */
const ROUND = 1.1;
const GAP = 0.7;

const point = (radius: number, angle: number): string =>
  `${(CENTRE + radius * Math.sin(angle)).toFixed(3)} ${(CENTRE - radius * Math.cos(angle)).toFixed(3)}`;

/**
 * SVG path of the slice between two shares of the whole (0 to 1, clockwise from the top), drawn small enough that a round
 * stroke of its own colour brings it to full size. A slice too thin for its round ends becomes a short round mark.
 */
export function donutSlice(from: number, to: number): string {
  const outer = OUTER - ROUND;
  const inner = INNER + ROUND;
  if (to - from >= 0.9999) {
    const ring = (r: number): string => `M${point(r, 0)}A${r} ${r} 0 1 1 ${point(r, Math.PI)}A${r} ${r} 0 1 1 ${point(r, 0)}Z`;
    return ring(outer) + ring(inner);
  }
  const start = from * 2 * Math.PI;
  const end = to * 2 * Math.PI;
  const edges = (radius: number): [number, number] => {
    const inset = Math.asin((ROUND + GAP / 2) / radius);
    const middle = (start + end) / 2;
    return end - start > 2 * inset ? [start + inset, end - inset] : [middle, middle];
  };
  const [o1, o2] = edges(outer);
  const [i1, i2] = edges(inner);
  const large = (a: number, b: number): number => (b - a > Math.PI ? 1 : 0);
  return `M${point(outer, o1)}A${outer} ${outer} 0 ${large(o1, o2)} 1 ${point(outer, o2)}L${point(inner, i2)}A${inner} ${inner} 0 ${large(i1, i2)} 0 ${point(inner, i1)}Z`;
}
