export function responsiveCardSize(preset, { width, height }, minimum) {
  const scale = Math.min(width / 1750, height / 1040);
  const factor = scale < 1 ? Math.max(.48, scale)
    : Math.min(1.28, Math.max(1, Math.min(width / 2560, height / 1360)));
  return {
    w: Math.max(minimum.w, Math.min(Math.round(preset.w * factor), width - 84)),
    h: Math.max(minimum.h, Math.min(Math.round(preset.h * factor), height - 32)),
  };
}
