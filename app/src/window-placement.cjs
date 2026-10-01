function center(area, width = 380, height = 560) {
  return {x: Math.round(area.x + Math.max(0, area.width - width) / 2), y: Math.round(area.y + Math.max(0, area.height - height) / 2), width, height};
}
function restore(saved, areas, fallback) {
  if (!Number.isFinite(saved?.x) || !Number.isFinite(saved?.y)) return center(fallback);
  // Keep the title bar and the whole avatar on a connected display.
  const area = areas.find(a => saved.x >= a.x && saved.x < a.x + a.width && saved.y >= a.y && saved.y < a.y + a.height);
  if (!area) return center(fallback);
  return {...center(area), x: Math.round(Math.max(area.x, Math.min(saved.x, area.x + Math.max(0, area.width - 380)))), y: Math.round(Math.max(area.y, Math.min(saved.y, area.y + Math.max(0, area.height - 560))))};
}
module.exports = {center, restore};
