export interface TreemapRect {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Two rows, as the mockup lays the treemap out: each tile goes to the row with the smaller total
 * so far, a row's height is its share of all counts, and a tile's width its share of the row.
 * Every area is proportional to its count, the rows fill the box, and the same input always
 * gives the same layout.
 */
export function treemapLayout(
  tiles: readonly { key: string; count: number }[],
  width: number,
  height: number,
): TreemapRect[] {
  const rows: { key: string; count: number }[][] = [[], []];
  const sums = [0, 0];
  for (const tile of tiles) {
    const row = (sums[0] ?? 0) <= (sums[1] ?? 0) ? 0 : 1;
    rows[row]?.push(tile);
    sums[row] = (sums[row] ?? 0) + tile.count;
  }
  const total = (sums[0] ?? 0) + (sums[1] ?? 0);
  if (total === 0) return [];
  const placed = new Map<string, TreemapRect>();
  let y = 0;
  rows.forEach((row, index) => {
    const sum = sums[index] ?? 0;
    if (sum === 0) return;
    const h = (sum / total) * height;
    let x = 0;
    for (const tile of row) {
      const w = (tile.count / sum) * width;
      placed.set(tile.key, { key: tile.key, x, y, w, h });
      x += w;
    }
    y += h;
  });
  return tiles.flatMap((tile) => {
    const rect = placed.get(tile.key);
    return rect ? [rect] : [];
  });
}
