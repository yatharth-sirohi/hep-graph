// tiles.js — how a picture far larger than the screen is cut into tiles (scene.js picture).
// Pure arithmetic, no three.js, so that Node can check it (tests/test_atlas_tours3d.py).
//
// Every tile is rendered at one size (the tile and a margin all round), so that whatever is
// measured in the render's own pixels or in its -1..1 space is the same in all of them; the
// last column and row render past the picture's edge and are cut.

/** {view: the size to render each tile at, tiles: [{x, y, width, height, offsetX, offsetY}]}:
 * `x, y, width, height` is the part of the picture a tile fills; its pixels are those at
 * (margin, margin) of the render, whose own corner is at (offsetX, offsetY) of the picture. */
export function tilePlan(width, height, tile, margin) {
  const side = { width: Math.min(tile, width), height: Math.min(tile, height) };
  const tiles = [];
  for (let y = 0; y < height; y += side.height) {
    for (let x = 0; x < width; x += side.width) {
      tiles.push({
        x, y, width: Math.min(side.width, width - x), height: Math.min(side.height, height - y),
        offsetX: x - margin, offsetY: y - margin,
      });
    }
  }
  return { view: { width: side.width + 2 * margin, height: side.height + 2 * margin }, tiles };
}
