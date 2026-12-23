import { donutSlice } from './donut';

const numbers = (path: string): number[] => (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('donutSlice', () => {
  it('draws a slice inside its own share', () => {
    const [x, y] = numbers(donutSlice(0, 0.25));
    expect(x).toBeGreaterThan(21); // right of the top: the gap
    expect(y).toBeLessThan(21);
    expect(donutSlice(0, 0.25)).toContain(' 0 0 1 ');
    expect(donutSlice(0, 0.75)).toContain(' 0 1 1 '); // more than half: the long way round
  });

  it('keeps a very thin slice visible and a single one a closed ring', () => {
    expect(numbers(donutSlice(0.5, 0.501)).every(Number.isFinite)).toBe(true);
    expect(donutSlice(0, 1).match(/Z/g)).toHaveLength(2);
  });
});
