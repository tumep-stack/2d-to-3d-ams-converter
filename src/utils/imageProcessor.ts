export interface ColorSpec {
  hex: string;
  active: boolean;
}

export interface ImageSettings {
  numColors: number;
  thickness: number;
  layerHeight: number;
  puzzleMode: boolean; // true = puzzle mode (flush), false = stacked mode (layered heights)
  resolution: number; // max dimension (64, 128, 256, 512)
  widthMM: number;       // X dimension in mm
  heightMM: number;      // Y dimension in mm
  aspectRatioLock: boolean; // lock aspect ratio
  smartBackgroundRemoval: boolean; // perform flood-fill background removal
  noiseThreshold: number; // threshold in pixel count for island removal (connected components)
  edgeSmoothing: number; // threshold / tolerance for Douglas-Peucker contour simplification
  outlineEnabled: boolean; // enable boundary outline
  outlineWidthMM: number; // width of boundary outline in mm
  outlineColor: string; // color of boundary outline (hex)
  keyringEnabled: boolean; // enable keyring hole generator
  keyringDiameter: number; // diameter of keyring hole in mm
  keyringX: number; // X position of keyring hole in mm
  keyringY: number; // Y position of keyring hole in mm
  colorMergeThreshold: number; // perceptual color difference threshold (Delta E)
}

/**
 * Converts an RGB color to Hex string.
 */
export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (val: number) => Math.max(0, Math.min(255, Math.round(val)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Converts a Hex string to RGB.
 */
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const cleanHex = hex.replace(/^#/, "");
  const num = parseInt(cleanHex, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export interface LabColor {
  L: number;
  a: number;
  b: number;
}

/**
 * Converts RGB to CIELAB space.
 */
export function rgbToLab(r: number, g: number, b: number): LabColor {
  // 1. Normalize RGB to [0, 1]
  let rNorm = r / 255;
  let gNorm = g / 255;
  let bNorm = b / 255;

  // 2. sRGB companding to linear RGB
  rNorm = rNorm > 0.04045 ? Math.pow((rNorm + 0.055) / 1.055, 2.4) : rNorm / 12.92;
  gNorm = gNorm > 0.04045 ? Math.pow((gNorm + 0.055) / 1.055, 2.4) : gNorm / 12.92;
  bNorm = bNorm > 0.04045 ? Math.pow((bNorm + 0.055) / 1.055, 2.4) : bNorm / 12.92;

  // 3. Linear RGB to XYZ (using D65 standard illuminant reference white)
  const x = rNorm * 0.4124 + gNorm * 0.3576 + bNorm * 0.1805;
  const y = rNorm * 0.2126 + gNorm * 0.7152 + bNorm * 0.0722;
  const z = rNorm * 0.0193 + gNorm * 0.1192 + bNorm * 0.9505;

  // 4. XYZ to CIELAB
  // Reference white D65: [95.047, 100.000, 108.883]
  const Xn = 95.047;
  const Yn = 100.000;
  const Zn = 108.883;

  const xRel = (x * 100) / Xn;
  const yRel = (y * 100) / Yn;
  const zRel = (z * 100) / Zn;

  const fX = xRel > 0.008856 ? Math.pow(xRel, 1 / 3) : 7.787 * xRel + 16 / 116;
  const fY = yRel > 0.008856 ? Math.pow(yRel, 1 / 3) : 7.787 * yRel + 16 / 116;
  const fZ = zRel > 0.008856 ? Math.pow(zRel, 1 / 3) : 7.787 * zRel + 16 / 116;

  const L = 116 * fY - 16;
  const aVal = 500 * (fX - fY);
  const bVal = 200 * (fY - fZ);

  return { L, a: aVal, b: bVal };
}

/**
 * Converts CIELAB space to RGB.
 */
export function labToRgb(L: number, a: number, b: number): { r: number; g: number; b: number } {
  // 1. LAB to XYZ
  const Xn = 95.047;
  const Yn = 100.000;
  const Zn = 108.883;

  const fY = (L + 16) / 116;
  const fX = a / 500 + fY;
  const fZ = fY - b / 200;

  const xRel = Math.pow(fX, 3) > 0.008856 ? Math.pow(fX, 3) : (fX - 16 / 116) / 7.787;
  const fY3 = Math.pow(fY, 3);
  const yRel = fY3 > 0.008856 ? fY3 : (fY - 16 / 116) / 7.787;
  const zRel = Math.pow(fZ, 3) > 0.008856 ? Math.pow(fZ, 3) : (fZ - 16 / 116) / 7.787;

  const x = (xRel * Xn) / 100;
  const y = (yRel * Yn) / 100;
  const z = (zRel * Zn) / 100;

  // 2. XYZ to sRGB
  let rLinear = x * 3.2406 + y * -1.5372 + z * -0.4986;
  let gLinear = x * -0.9689 + y * 1.8758 + z * 0.0415;
  let bLinear = x * 0.0557 + y * -0.2040 + z * 1.0570;

  const convertLinear = (val: number) => {
    return val > 0.0031308 ? 1.055 * Math.pow(val, 1 / 2.4) - 0.055 : 12.92 * val;
  };

  const rOut = Math.max(0, Math.min(255, Math.round(convertLinear(rLinear) * 255)));
  const gOut = Math.max(0, Math.min(255, Math.round(convertLinear(gLinear) * 255)));
  const bOut = Math.max(0, Math.min(255, Math.round(convertLinear(bLinear) * 255)));

  return { r: rOut, g: gOut, b: bOut };
}

/**
 * Calculates Euclidean distance in CIELAB space (Delta E 1976).
 */
export function deltaE76(c1: LabColor, c2: LabColor): number {
  return Math.sqrt((c1.L - c2.L) ** 2 + (c1.a - c2.a) ** 2 + (c1.b - c2.b) ** 2);
}

/**
 * Performs K-Means clustering on image pixel data to quantize colors in CIELAB space.
 * Sub-samples pixels to ensure near-instantaneous execution.
 */
export function quantizeColors(
  pixelData: Uint8ClampedArray,
  numColors: number,
  colorMergeThreshold: number = 12,
  maxIterations: number = 10
): { colors: string[]; assignments: number[] } {
  const len = pixelData.length / 4;

  // 1. Sub-sample pixels for fast centroid training, and convert to LAB
  const sampleStep = Math.max(1, Math.floor(len / 3000)); // Train on up to 3000 points
  const trainingPoints: LabColor[] = [];
  for (let i = 0; i < len; i += sampleStep) {
    trainingPoints.push(
      rgbToLab(
        pixelData[i * 4],
        pixelData[i * 4 + 1],
        pixelData[i * 4 + 2]
      )
    );
  }

  // Find unique color count to limit total cluster count
  const uniqueKeys = new Set<number>();
  for (let i = 0; i < len; i += sampleStep) {
    const r = pixelData[i * 4];
    const g = pixelData[i * 4 + 1];
    const b = pixelData[i * 4 + 2];
    const key = (r << 16) | (g << 8) | b;
    uniqueKeys.add(key);
  }
  const uniqueColorCount = uniqueKeys.size;

  // K clusters where K is larger than numColors to capture minor colors
  const K = Math.min(uniqueColorCount, Math.max(24, numColors * 2));

  // 2. Initialize centroids using K-Means++ style selection in LAB space
  const centroids: LabColor[] = [];
  if (trainingPoints.length > 0 && K > 0) {
    centroids.push(trainingPoints[Math.floor(Math.random() * trainingPoints.length)]);

    while (centroids.length < K && centroids.length < trainingPoints.length) {
      let bestCandidate: LabColor | null = null;
      let maxMinDist = -1;
      let foundValidCandidate = false;

      const maxAttempts = 100;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const candidate = trainingPoints[Math.floor(Math.random() * trainingPoints.length)];
        let minDistToAnyCentroid = Infinity;
        for (const centroid of centroids) {
          const d = deltaE76(candidate, centroid);
          if (d < minDistToAnyCentroid) {
            minDistToAnyCentroid = d;
          }
        }

        if (minDistToAnyCentroid >= colorMergeThreshold) {
          if (!foundValidCandidate || minDistToAnyCentroid > maxMinDist) {
            maxMinDist = minDistToAnyCentroid;
            bestCandidate = candidate;
            foundValidCandidate = true;
          }
        } else if (!foundValidCandidate) {
          if (minDistToAnyCentroid > maxMinDist) {
            maxMinDist = minDistToAnyCentroid;
            bestCandidate = candidate;
          }
        }
      }

      if (bestCandidate) {
        centroids.push(bestCandidate);
      } else {
        break;
      }
    }
  }

  // 3. Iterative clustering to converge the K centroids in LAB space
  let trainingAssignments = new Int32Array(trainingPoints.length);
  if (centroids.length > 0) {
    for (let iter = 0; iter < maxIterations; iter++) {
      let changed = false;
      for (let i = 0; i < trainingPoints.length; i++) {
        const pt = trainingPoints[i];
        let bestIndex = 0;
        let minDist = Infinity;
        for (let k = 0; k < centroids.length; k++) {
          const d = deltaE76(pt, centroids[k]);
          if (d < minDist) {
            minDist = d;
            bestIndex = k;
          }
        }
        if (trainingAssignments[i] !== bestIndex) {
          trainingAssignments[i] = bestIndex;
          changed = true;
        }
      }

      if (!changed) break;

      const sums = Array.from({ length: centroids.length }, () => ({ L: 0, a: 0, b: 0, count: 0 }));
      for (let i = 0; i < trainingPoints.length; i++) {
        const cluster = trainingAssignments[i];
        const pt = trainingPoints[i];
        sums[cluster].L += pt.L;
        sums[cluster].a += pt.a;
        sums[cluster].b += pt.b;
        sums[cluster].count++;
      }

      for (let k = 0; k < centroids.length; k++) {
        if (sums[k].count > 0) {
          centroids[k].L = sums[k].L / sums[k].count;
          centroids[k].a = sums[k].a / sums[k].count;
          centroids[k].b = sums[k].b / sums[k].count;
        }
      }
    }
  }

  // Ensure we have at least 1 centroid
  if (centroids.length === 0) {
    centroids.push(rgbToLab(128, 128, 128));
  }

  // 4. Assign ALL pixels to the converged K centroids (working in LAB space to find closest centroid)
  const allAssignmentsToK: number[] = [];
  allAssignmentsToK.length = len;
  const counts = new Array(centroids.length).fill(0);

  for (let i = 0; i < len; i++) {
    const pt = rgbToLab(
      pixelData[i * 4],
      pixelData[i * 4 + 1],
      pixelData[i * 4 + 2]
    );
    let bestIndex = 0;
    let minDist = Infinity;
    for (let k = 0; k < centroids.length; k++) {
      const d = deltaE76(pt, centroids[k]);
      if (d < minDist) {
        minDist = d;
        bestIndex = k;
      }
    }
    allAssignmentsToK[i] = bestIndex;
    counts[bestIndex]++;
  }

  // 5. Sort detected colors by pixel frequency (dominant area size first)
  const centroidWithIndex = centroids.map((c, idx) => ({
    centroid: c,
    originalIdx: idx,
    count: counts[idx],
  }));

  centroidWithIndex.sort((a, b) => b.count - a.count);

  // Take top N (numColors) dominant centroids
  const topNCount = Math.min(numColors, centroidWithIndex.length);
  const topNCentroidsWithIndex = centroidWithIndex.slice(0, topNCount);

  // Build the final initial active palette centroids
  const finalCentroids: LabColor[] = topNCentroidsWithIndex.map(x => x.centroid);

  // 6. Post-K-Means Consolidation / Deduplication of final centroids
  const acceptedCentroids: LabColor[] = [];
  const mapFinalToAccepted = new Int32Array(finalCentroids.length);

  for (let i = 0; i < finalCentroids.length; i++) {
    const candidate = finalCentroids[i];
    let bestMatchIdx = -1;
    let minDist = Infinity;

    for (let j = 0; j < acceptedCentroids.length; j++) {
      const d = deltaE76(candidate, acceptedCentroids[j]);
      if (d < minDist) {
        minDist = d;
        bestMatchIdx = j;
      }
    }

    if (minDist < colorMergeThreshold && bestMatchIdx !== -1) {
      mapFinalToAccepted[i] = bestMatchIdx;
    } else {
      acceptedCentroids.push(candidate);
      mapFinalToAccepted[i] = acceptedCentroids.length - 1;
    }
  }

  // Convert the accepted LAB centroids back to RGB and hex format
  const finalColors = acceptedCentroids.map(c => {
    const rgb = labToRgb(c.L, c.a, c.b);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  });

  // Build the complete lookup mapping from K original centroids down to our final accepted centroids
  const mapKToAccepted = new Int32Array(centroids.length);

  for (let k = 0; k < centroids.length; k++) {
    const topIdx = topNCentroidsWithIndex.findIndex(x => x.originalIdx === k);
    if (topIdx !== -1) {
      mapKToAccepted[k] = mapFinalToAccepted[topIdx];
    } else {
      const currentCentroid = centroids[k];
      let bestAcceptedIdx = 0;
      let minDist = Infinity;
      for (let aIdx = 0; aIdx < acceptedCentroids.length; aIdx++) {
        const d = deltaE76(currentCentroid, acceptedCentroids[aIdx]);
        if (d < minDist) {
          minDist = d;
          bestAcceptedIdx = aIdx;
        }
      }
      mapKToAccepted[k] = bestAcceptedIdx;
    }
  }

  // 7. Map all pixel assignments to final accepted indices
  const finalAssignments: number[] = [];
  finalAssignments.length = len;
  for (let i = 0; i < len; i++) {
    const kIdx = allAssignmentsToK[i];
    finalAssignments[i] = mapKToAccepted[kIdx];
  }

  return {
    colors: finalColors,
    assignments: finalAssignments,
  };
}

/**
 * Smart Background Removal using 4-way contiguous border-based flood fill.
 * Returns a mask where 1 indicates an excluded/background pixel and 0 is kept.
 */
export function getExcludedPixels(
  assignments: number[],
  colors: ColorSpec[],
  width: number,
  height: number,
  smartBackgroundRemoval: boolean
): Uint8Array {
  const excluded = new Uint8Array(width * height);

  // 1. If smart background removal is enabled, run the border flood-fill first
  if (smartBackgroundRemoval && width > 0 && height > 0) {
    const visited = new Uint8Array(width * height);
    const queue: number[] = [];

    // The background color is defined by the pixel at (0,0)
    const bgColorIdx = assignments[0];

    const pushIfBgBorder = (x: number, y: number) => {
      const idx = y * width + x;
      if (idx >= 0 && idx < assignments.length && visited[idx] === 0) {
        if (assignments[idx] === bgColorIdx) {
          visited[idx] = 1;
          excluded[idx] = 1;
          queue.push(idx);
        }
      }
    };

    // Check top and bottom edges
    for (let x = 0; x < width; x++) {
      pushIfBgBorder(x, 0);
      pushIfBgBorder(x, height - 1);
    }
    // Check left and right edges
    for (let y = 0; y < height; y++) {
      pushIfBgBorder(0, y);
      pushIfBgBorder(width - 1, y);
    }

    // BFS flood-fill (4-way connectivity) for background color
    let head = 0;
    while (head < queue.length) {
      const idx = queue[head++];
      const x = idx % width;
      const y = Math.floor(idx / width);

      const neighbors = [
        { nx: x + 1, ny: y },
        { nx: x - 1, ny: y },
        { nx: x, ny: y + 1 },
        { nx: x, ny: y - 1 },
      ];

      for (const { nx, ny } of neighbors) {
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
          const nIdx = ny * width + nx;
          if (visited[nIdx] === 0) {
            if (assignments[nIdx] === bgColorIdx) {
              visited[nIdx] = 1;
              excluded[nIdx] = 1;
              queue.push(nIdx);
            }
          }
        }
      }
    }
  }

  // 2. Next, apply manual inactive color overrides to all remaining pixels of inactive color slots
  for (let i = 0; i < assignments.length; i++) {
    const colorIdx = assignments[i];
    if (colorIdx >= 0 && colorIdx < colors.length) {
      if (!colors[colorIdx].active) {
        excluded[i] = 1;
      }
    }
  }

  return excluded;
}

/**
 * Generates a binary mask of the color boundary outline.
 * Returns a Uint8Array of size width * height where 1 indicates outline, 0 otherwise.
 */
export function getNearestActiveColorIndex(
  assignments: number[],
  colors: ColorSpec[],
  width: number,
  height: number,
  settings: ImageSettings,
  excluded: Uint8Array
): number {
  const scaleX = settings.widthMM / width;
  const scaleY = settings.heightMM / height;

  let nearestColorIdx = -1;
  let minDist = Infinity;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (excluded[idx] === 0) {
        const px_mm = (x - width / 2) * scaleX;
        const py_mm = -(y - height / 2) * scaleY;
        const dx = px_mm - settings.keyringX;
        const dy = py_mm - settings.keyringY;
        const dist = dx * dx + dy * dy;
        if (dist < minDist) {
          minDist = dist;
          nearestColorIdx = assignments[idx];
        }
      }
    }
  }

  if (nearestColorIdx === -1) {
    nearestColorIdx = colors.findIndex(c => c.active);
  }
  if (nearestColorIdx === -1) {
    nearestColorIdx = 0;
  }

  return nearestColorIdx;
}

export function applyKeyringToPixels(
  assignments: number[],
  colors: ColorSpec[],
  width: number,
  height: number,
  settings: ImageSettings,
  excluded: Uint8Array
): { modifiedAssignments: number[]; modifiedExcluded: Uint8Array; nearestColorIdx: number } {
  const modifiedAssignments = [...assignments];
  const modifiedExcluded = new Uint8Array(excluded);

  if (!settings.keyringEnabled) {
    return { modifiedAssignments, modifiedExcluded, nearestColorIdx: 0 };
  }

  const scaleX = settings.widthMM / width;
  const scaleY = settings.heightMM / height;

  const nearestColorIdx = getNearestActiveColorIndex(assignments, colors, width, height, settings, excluded);

  const r = settings.keyringDiameter / 2;
  const R = r + 0.8;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const px_mm = (x - width / 2) * scaleX;
      const py_mm = -(y - height / 2) * scaleY;
      const dx = px_mm - settings.keyringX;
      const dy = py_mm - settings.keyringY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist <= r) {
        modifiedExcluded[idx] = 1;
      } else if (dist <= R) {
        modifiedExcluded[idx] = 0;
        modifiedAssignments[idx] = nearestColorIdx;
      }
    }
  }

  return { modifiedAssignments, modifiedExcluded, nearestColorIdx };
}

export function getOutlineMask(
  assignments: number[],
  colors: ColorSpec[],
  width: number,
  height: number,
  settings: ImageSettings,
  overrideExcluded?: Uint8Array
): Uint8Array {
  const outlineMask = new Uint8Array(width * height);
  if (!settings.outlineEnabled || width === 0 || height === 0) {
    return outlineMask;
  }

  const scaleX = settings.widthMM / width;
  const scaleY = settings.heightMM / height;
  const halfPixelMM = 0.5 * Math.min(scaleX, scaleY);

  const excluded = overrideExcluded || getExcludedPixels(assignments, colors, width, height, settings.smartBackgroundRemoval);

  // Allocate source grids and distance maps
  const outerSrcX = new Int16Array(width * height).fill(-1);
  const outerSrcY = new Int16Array(width * height).fill(-1);
  const outerDist = new Float32Array(width * height).fill(Infinity);

  const internalSrcX = new Int16Array(width * height).fill(-1);
  const internalSrcY = new Int16Array(width * height).fill(-1);
  const internalDist = new Float32Array(width * height).fill(Infinity);

  // 1. Identify seeds and initialize distances
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (excluded[idx] === 1) continue;

      const color = assignments[idx];
      let isOuterSeed = false;
      let isInternalSeed = false;

      // Check 4-way neighbors to find boundaries
      const neighbors = [
        { nx: x + 1, ny: y },
        { nx: x - 1, ny: y },
        { nx: x, ny: y + 1 },
        { nx: x, ny: y - 1 },
      ];

      for (const { nx, ny } of neighbors) {
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
          isOuterSeed = true;
        } else {
          const nIdx = ny * width + nx;
          if (excluded[nIdx] === 1) {
            isOuterSeed = true;
          } else if (assignments[nIdx] !== color) {
            isInternalSeed = true;
          }
        }
      }

      if (isOuterSeed) {
        outerSrcX[idx] = x;
        outerSrcY[idx] = y;
        outerDist[idx] = halfPixelMM;
      }
      if (isInternalSeed) {
        internalSrcX[idx] = x;
        internalSrcY[idx] = y;
        internalDist[idx] = halfPixelMM;
      }
    }
  }

  // Helper to check and update distance for a pixel (x, y) using a neighbor's source
  const updatePixel = (
    x: number,
    y: number,
    nx: number,
    ny: number,
    srcX: Int16Array,
    srcY: Int16Array,
    distArr: Float32Array
  ) => {
    const idx = y * width + x;
    const nIdx = ny * width + nx;
    const nsx = srcX[nIdx];
    const nsy = srcY[nIdx];

    if (nsx !== -1 && nsy !== -1) {
      const dx = (x - nsx) * scaleX;
      const dy = (y - nsy) * scaleY;
      const d = Math.sqrt(dx * dx + dy * dy) + halfPixelMM;
      if (d < distArr[idx]) {
        distArr[idx] = d;
        srcX[idx] = nsx;
        srcY[idx] = nsy;
      }
    }
  };

  // 2. Scan passes for outer boundary distance
  // Forward pass (top-left to bottom-right)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (excluded[idx] === 1) continue;

      // Check left
      if (x > 0) updatePixel(x, y, x - 1, y, outerSrcX, outerSrcY, outerDist);
      // Check top-left
      if (x > 0 && y > 0) updatePixel(x, y, x - 1, y - 1, outerSrcX, outerSrcY, outerDist);
      // Check top
      if (y > 0) updatePixel(x, y, x, y - 1, outerSrcX, outerSrcY, outerDist);
      // Check top-right
      if (x < width - 1 && y > 0) updatePixel(x, y, x + 1, y - 1, outerSrcX, outerSrcY, outerDist);
    }
  }

  // Backward pass (bottom-right to top-left)
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const idx = y * width + x;
      if (excluded[idx] === 1) continue;

      // Check right
      if (x < width - 1) updatePixel(x, y, x + 1, y, outerSrcX, outerSrcY, outerDist);
      // Check bottom-right
      if (x < width - 1 && y < height - 1) updatePixel(x, y, x + 1, y + 1, outerSrcX, outerSrcY, outerDist);
      // Check bottom
      if (y < height - 1) updatePixel(x, y, x, y + 1, outerSrcX, outerSrcY, outerDist);
      // Check bottom-left
      if (x > 0 && y < height - 1) updatePixel(x, y, x - 1, y + 1, outerSrcX, outerSrcY, outerDist);
    }
  }

  // 3. Scan passes for internal boundary distance
  // Forward pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (excluded[idx] === 1) continue;

      if (x > 0) updatePixel(x, y, x - 1, y, internalSrcX, internalSrcY, internalDist);
      if (x > 0 && y > 0) updatePixel(x, y, x - 1, y - 1, internalSrcX, internalSrcY, internalDist);
      if (y > 0) updatePixel(x, y, x, y - 1, internalSrcX, internalSrcY, internalDist);
      if (x < width - 1 && y > 0) updatePixel(x, y, x + 1, y - 1, internalSrcX, internalSrcY, internalDist);
    }
  }

  // Backward pass
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const idx = y * width + x;
      if (excluded[idx] === 1) continue;

      if (x < width - 1) updatePixel(x, y, x + 1, y, internalSrcX, internalSrcY, internalDist);
      if (x < width - 1 && y < height - 1) updatePixel(x, y, x + 1, y + 1, internalSrcX, internalSrcY, internalDist);
      if (y < height - 1) updatePixel(x, y, x, y + 1, internalSrcX, internalSrcY, internalDist);
      if (x > 0 && y < height - 1) updatePixel(x, y, x - 1, y + 1, internalSrcX, internalSrcY, internalDist);
    }
  }

  const maxOuterWidth = settings.outlineWidthMM;
  const maxInternalWidth = settings.outlineWidthMM / 2;

  // Build the final combined outline mask
  for (let i = 0; i < outlineMask.length; i++) {
    if (excluded[i] === 0 && (outerDist[i] <= maxOuterWidth || internalDist[i] <= maxInternalWidth)) {
      outlineMask[i] = 1;
    }
  }

  return outlineMask;
}

/**
 * Greedily merges contiguous pixel runs into 2D rectangles to optimize the 3D model.
 * This is 100% watertight, avoids self-intersections, and produces highly efficient geometry.
 */
/**
 * Mode filter to clean up anti-aliasing artifacts on quantized color indices.
 */
export function applyModeFilter(assignments: number[], width: number, height: number): number[] {
  const result = [...assignments];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const counts: Record<number, number> = {};
      let maxCount = 0;
      let modeVal = assignments[y * width + x];

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const val = assignments[ny * width + nx];
          counts[val] = (counts[val] || 0) + 1;
          if (counts[val] > maxCount) {
            maxCount = counts[val];
            modeVal = val;
          }
        }
      }
      result[y * width + x] = modeVal;
    }
  }
  return result;
}

/**
 * Connected Component Filtering (Island Removal) with 8-way connectivity
 * and dominant boundary-neighbor reassignment.
 */
export function removeSmallIslands(
  assignments: number[],
  width: number,
  height: number,
  threshold: number
): number[] {
  if (threshold <= 0) return assignments;

  const result = [...assignments];
  const visited = new Uint8Array(width * height);

  for (let i = 0; i < assignments.length; i++) {
    if (visited[i] === 1) continue;

    const color = result[i];
    const componentIndices: number[] = [];
    const queue: number[] = [i];
    visited[i] = 1;
    let head = 0;

    // 1. BFS to gather the connected component (8-way)
    while (head < queue.length) {
      const idx = queue[head++];
      componentIndices.push(idx);

      const cx = idx % width;
      const cy = Math.floor(idx / width);

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= width) continue;

          const nIdx = ny * width + nx;
          if (visited[nIdx] === 0 && result[nIdx] === color) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }

    // 2. If component size is below threshold, find boundary neighbor colors and reassign
    if (componentIndices.length < threshold) {
      const componentSet = new Set(componentIndices);
      const neighborColors: Record<number, number> = {};
      let maxNeighborCount = 0;
      let dominantNeighborColor = color;

      for (const idx of componentIndices) {
        const cx = idx % width;
        const cy = Math.floor(idx / width);

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;

            const nIdx = ny * width + nx;
            if (!componentSet.has(nIdx)) {
              const nColor = result[nIdx];
              neighborColors[nColor] = (neighborColors[nColor] || 0) + 1;
              if (neighborColors[nColor] > maxNeighborCount) {
                maxNeighborCount = neighborColors[nColor];
                dominantNeighborColor = nColor;
              }
            }
          }
        }
      }

      // Re-assign all pixels in this component
      for (const idx of componentIndices) {
        result[idx] = dominantNeighborColor;
      }
    }
  }

  return result;
}

/**
 * Combines Mode Filter and Island Removal algorithms.
 */
export function postProcessAssignments(
  assignments: number[],
  width: number,
  height: number,
  noiseThreshold: number
): number[] {
  let processed = applyModeFilter(assignments, width, height);
  if (noiseThreshold > 0) {
    processed = removeSmallIslands(processed, width, height, noiseThreshold);
  }
  return processed;
}

export interface QuantizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Greedily merges contiguous mask pixel runs into 2D rectangles to optimize the 3D model.
 * Extremely fast, watertight, and highly optimized for rendering/slicing thin/complex features.
 */
export function extractMaskRectangles(
  mask: Uint8Array,
  width: number,
  height: number
): QuantizedRect[] {
  const visited = new Uint8Array(width * height);
  const rects: QuantizedRect[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (mask[idx] === 1 && visited[idx] === 0) {
        // Find maximum width of active sequence in this row
        let w = 0;
        while (
          x + w < width &&
          mask[y * width + (x + w)] === 1 &&
          visited[y * width + (x + w)] === 0
        ) {
          w++;
        }

        // Expand vertically
        let h = 1;
        let canExpand = true;
        while (y + h < height && canExpand) {
          for (let k = 0; k < w; k++) {
            const checkIdx = (y + h) * width + (x + k);
            if (mask[checkIdx] !== 1 || visited[checkIdx] !== 0) {
              canExpand = false;
              break;
            }
          }
          if (canExpand) {
            h++;
          }
        }

        // Mark these pixels as visited
        for (let r = 0; r < h; r++) {
          for (let c = 0; c < w; c++) {
            visited[(y + r) * width + (x + c)] = 1;
          }
        }

        rects.push({ x, y, w, h });
      }
    }
  }

  return rects;
}

export function extractColorRectangles(
  assignments: number[],
  targetColorIndex: number,
  width: number,
  height: number,
  excluded?: Uint8Array
): QuantizedRect[] {
  const visited = new Uint8Array(width * height);
  const rects: QuantizedRect[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const isTarget = assignments[idx] === targetColorIndex && (!excluded || excluded[idx] === 0);
      if (isTarget && visited[idx] === 0) {
        // Find maximum width of active sequence in this row
        let w = 0;
        while (
          x + w < width &&
          assignments[y * width + (x + w)] === targetColorIndex &&
          (!excluded || excluded[y * width + (x + w)] === 0) &&
          visited[y * width + (x + w)] === 0
        ) {
          w++;
        }

        // Expand vertically
        let h = 1;
        let canExpand = true;
        while (y + h < height && canExpand) {
          // Check if all pixels in the row segment [x, x + w - 1] at row y + h are valid
          for (let k = 0; k < w; k++) {
            const checkIdx = (y + h) * width + (x + k);
            const isNTarget = assignments[checkIdx] === targetColorIndex && (!excluded || excluded[checkIdx] === 0);
            if (!isNTarget || visited[checkIdx] !== 0) {
              canExpand = false;
              break;
            }
          }
          if (canExpand) {
            h++;
          }
        }

        // Mark these pixels as visited
        for (let r = 0; r < h; r++) {
          for (let c = 0; c < w; c++) {
            visited[(y + r) * width + (x + c)] = 1;
          }
        }

        rects.push({ x, y, w, h });
      }
    }
  }

  return rects;
}

interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Traces contours of a binary mask cell-by-cell.
 * Returns outer contours (clockwise, signed area > 0) and holes (counterclockwise, signed area < 0).
 */
export function traceBinaryContours(
  mask: Uint8Array,
  width: number,
  height: number
): { points: { x: number; y: number }[] }[] {
  const edges: Edge[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] === 1) {
        // Top edge
        if (y === 0 || mask[(y - 1) * width + x] === 0) {
          edges.push({ x1: x, y1: y, x2: x + 1, y2: y });
        }
        // Right edge
        if (x === width - 1 || mask[y * width + x + 1] === 0) {
          edges.push({ x1: x + 1, y1: y, x2: x + 1, y2: y + 1 });
        }
        // Bottom edge
        if (y === height - 1 || mask[(y + 1) * width + x] === 0) {
          edges.push({ x1: x + 1, y1: y + 1, x2: x, y2: y + 1 });
        }
        // Left edge
        if (x === 0 || mask[y * width + x - 1] === 0) {
          edges.push({ x1: x, y1: y + 1, x2: x, y2: y });
        }
      }
    }
  }

  if (edges.length === 0) return [];

  // Map of start vertex -> list of outgoing edges
  const startToEdges = new Map<string, Edge[]>();
  for (const edge of edges) {
    const key = `${edge.x1},${edge.y1}`;
    if (!startToEdges.has(key)) {
      startToEdges.set(key, []);
    }
    startToEdges.get(key)!.push(edge);
  }

  const visitedEdges = new Set<string>();
  const getEdgeKey = (e: Edge) => `${e.x1},${e.y1}->${e.x2},${e.y2}`;

  const contours: { points: { x: number; y: number }[] }[] = [];

  for (const startEdge of edges) {
    const startKey = getEdgeKey(startEdge);
    if (visitedEdges.has(startKey)) continue;

    const points: { x: number; y: number }[] = [];
    points.push({ x: startEdge.x1, y: startEdge.y1 });

    let currentEdge = startEdge;
    visitedEdges.add(startKey);

    while (true) {
      points.push({ x: currentEdge.x2, y: currentEdge.y2 });

      const nextKey = `${currentEdge.x2},${currentEdge.y2}`;
      const candidates = startToEdges.get(nextKey) || [];

      // Find an unvisited candidate
      let nextEdge: Edge | null = null;
      for (const cand of candidates) {
        if (!visitedEdges.has(getEdgeKey(cand))) {
          nextEdge = cand;
          break;
        }
      }

      if (nextEdge) {
        visitedEdges.add(getEdgeKey(nextEdge));
        currentEdge = nextEdge;
      } else {
        break; // Loop completed
      }
    }

    // Ensure the contour is closed
    if (points.length > 2) {
      const pFirst = points[0];
      const pLast = points[points.length - 1];
      if (pFirst.x !== pLast.x || pFirst.y !== pLast.y) {
        points.push({ x: pFirst.x, y: pFirst.y });
      }
      contours.push({ points });
    }
  }

  return contours;
}

function getSqSegDist(
  p: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  let x = p1.x;
  let y = p1.y;
  let dx = p2.x - x;
  let dy = p2.y - y;

  if (dx !== 0 || dy !== 0) {
    let t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);

    if (t > 1) {
      x = p2.x;
      y = p2.y;
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }

  dx = p.x - x;
  dy = p.y - y;

  return dx * dx + dy * dy;
}

function douglasPeucker(
  points: { x: number; y: number }[],
  sqTolerance: number
): { x: number; y: number }[] {
  const len = points.length;
  if (len <= 2) return points;

  const markers = new Uint8Array(len);
  markers[0] = 1;
  markers[len - 1] = 1;

  function simplifyStep(start: number, end: number) {
    if (end <= start + 1) return;

    let maxSqDist = 0;
    let index = -1;

    for (let i = start + 1; i < end; i++) {
      const sqDist = getSqSegDist(points[i], points[start], points[end]);
      if (sqDist > maxSqDist) {
        index = i;
        maxSqDist = sqDist;
      }
    }

    if (maxSqDist > sqTolerance) {
      markers[index] = 1;
      simplifyStep(start, index);
      simplifyStep(index, end);
    }
  }

  simplifyStep(0, len - 1);

  const result: { x: number; y: number }[] = [];
  for (let i = 0; i < len; i++) {
    if (markers[i] === 1) {
      result.push(points[i]);
    }
  }
  return result;
}

/**
 * Simplifies a closed polygon using the Douglas-Peucker algorithm.
 */
export function simplifyPolygon(
  points: { x: number; y: number }[],
  tolerance: number
): { x: number; y: number }[] {
  if (tolerance <= 0) return points;
  return douglasPeucker(points, tolerance * tolerance);
}

/**
 * Computes signed area of a closed polygon using Shoelace formula.
 * Clockwise has area > 0; Counterclockwise (hole) has area < 0.
 */
export function getPolygonArea(points: { x: number; y: number }[]): number {
  let area = 0;
  const len = points.length;
  for (let i = 0; i < len - 1; i++) {
    area += (points[i].x * points[i + 1].y) - (points[i + 1].x * points[i].y);
  }
  return area / 2;
}

/**
 * Point-in-polygon containment test using Ray Casting.
 */
export function isPointInPolygon(
  p: { x: number; y: number },
  polygon: { x: number; y: number }[]
): boolean {
  let inside = false;
  const len = polygon.length;
  for (let i = 0, j = len - 1; i < len; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;

    const intersect = ((yi > p.y) !== (yj > p.y)) &&
      (p.x < (xj - xi) * (p.y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}
