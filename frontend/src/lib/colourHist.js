// 64-bin colour histogram (4 levels per RGB channel), computed in the browser.
// Near-white and transparent pixels are ignored so plain photo backgrounds
// don't dominate. Used identically for the product index and customer uploads.
export const colourHistogram = (img) => {
  const N = 64;
  const c = document.createElement("canvas");
  c.width = N; c.height = N;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const s = Math.min(N / img.width, N / img.height);
  ctx.drawImage(img, (N - img.width * s) / 2, (N - img.height * s) / 2, img.width * s, img.height * s);
  const { data } = ctx.getImageData(0, 0, N, N); // throws if the image is cross-origin tainted
  const hist = new Array(64).fill(0);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) continue;
    if (r > 235 && g > 235 && b > 235) continue;
    hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)] += 1;
    count += 1;
  }
  return count ? hist.map((v) => +(v / count).toFixed(5)) : hist;
};

// Human-readable dominant colour (for showing what we detected)
export const dominantColour = (hist) => {
  let best = 0;
  hist.forEach((v, i) => { if (v > hist[best]) best = i; });
  const r = (best >> 4) * 85, g = ((best >> 2) & 3) * 85, b = (best & 3) * 85;
  return `rgb(${r},${g},${b})`;
};
