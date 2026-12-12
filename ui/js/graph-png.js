// Capture the graph viewport, including its current camera, theme and highlights.
export function graphPng(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((image) => {
    if (image) resolve(image);
    else reject(new Error('Não foi possível gerar o PNG.'));
  }, 'image/png'));
}
