export interface ColorSpec {
  hex: string;
  active: boolean;
}

export interface ImageSettings {
  numColors: number;
  thickness: number;
  layerHeight: number;
  basePlateEnabled: boolean;
  basePlateThickness: number;
  puzzleMode: boolean; // true = puzzle mode (flush), false = stacked mode (layered heights)
  resolution: number; // max dimension (64, 128, 256, 512)
  widthMM: number;       // X dimension in mm
  heightMM: number;      // Y dimension in mm
  aspectRatioLock: boolean; // lock aspect ratio
  smartBackgroundRemoval: boolean; // perform flood-fill background removal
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

/**
 * Calculates Euclidean distance between two colors in RGB space.
 */
function colorDistance(
  c1: { r: number; g: number; b: number },
  c2: { r: number; g: number; b: number }
): number {
  return Math.sqrt((c1.r - c2.r) ** 2 + (c1.g - c2.g) ** 2 + (c1.b - c2.b) ** 2);
}

/**
 * Performs K-Means clustering on image pixel data to quantize colors.
 * Sub-samples pixels to ensure near-instantaneous execution.
 */
export function quantizeColors(
  pixelData: Uint8ClampedArray,
  numColors: number,
  maxIterations: number = 10
): { colors: string[]; assignments: number[] } {
  const len = pixelData.length / 4;

  // 1. Sub-sample pixels for fast centroid training
  const sampleStep = Math.max(1, Math.floor(len / 3000)); // Train on up to 3000 points
  const trainingPoints: { r: number; g: number; b: number }[] = [];
  for (let i = 0; i < len; i += sampleStep) {
    trainingPoints.push({
      r: pixelData[i * 4],
      g: pixelData[i * 4 + 1],
      b: pixelData[i * 4 + 2],
    });
  }

  // 2. Initialize centroids using K-Means++ style selection
  const centroids: { r: number; g: number; b: number }[] = [];
  if (trainingPoints.length > 0) {
    // Start with a random point
    centroids.push(trainingPoints[Math.floor(Math.random() * trainingPoints.length)]);

    while (centroids.length < numColors && centroids.length < trainingPoints.length) {
      let maxDist = -1;
      let nextCentroid = trainingPoints[0];

      // For a random set of candidates, find one that maximizes distance to nearest existing centroid
      const candidateCount = Math.min(50, trainingPoints.length);
      for (let c = 0; c < candidateCount; c++) {
        const candidate = trainingPoints[Math.floor(Math.random() * trainingPoints.length)];
        let minDistToAnyCentroid = Infinity;
        for (const centroid of centroids) {
          const d = colorDistance(candidate, centroid);
          if (d < minDistToAnyCentroid) {
            minDistToAnyCentroid = d;
          }
        }
        if (minDistToAnyCentroid > maxDist) {
          maxDist = minDistToAnyCentroid;
          nextCentroid = candidate;
        }
      }
      centroids.push(nextCentroid);
    }
  }

  // Fill up if we somehow have fewer centroids than numColors
  while (centroids.length < numColors) {
    centroids.push({ r: Math.random() * 255, g: Math.random() * 255, b: Math.random() * 255 });
  }

  // 3. Iterative clustering
  let assignments = new Int32Array(trainingPoints.length);
  for (let iter = 0; iter < maxIterations; iter++) {
    // Assignment step
    let changed = false;
    for (let i = 0; i < trainingPoints.length; i++) {
      const pt = trainingPoints[i];
      let bestIndex = 0;
      let minDist = Infinity;
      for (let k = 0; k < centroids.length; k++) {
        const d = colorDistance(pt, centroids[k]);
        if (d < minDist) {
          minDist = d;
          bestIndex = k;
        }
      }
      if (assignments[i] !== bestIndex) {
        assignments[i] = bestIndex;
        changed = true;
      }
    }

    if (!changed) break;

    // Update step
    const sums = Array.from({ length: numColors }, () => ({ r: 0, g: 0, b: 0, count: 0 }));
    for (let i = 0; i < trainingPoints.length; i++) {
      const cluster = assignments[i];
      const pt = trainingPoints[i];
      sums[cluster].r += pt.r;
      sums[cluster].g += pt.g;
      sums[cluster].b += pt.b;
      sums[cluster].count++;
    }

    for (let k = 0; k < numColors; k++) {
      if (sums[k].count > 0) {
        centroids[k].r = sums[k].r / sums[k].count;
        centroids[k].g = sums[k].g / sums[k].count;
        centroids[k].b = sums[k].b / sums[k].count;
      }
    }
  }

  // 4. Assign ALL pixels to final centroids
  const finalColors = centroids.map((c) => rgbToHex(c.r, c.g, c.b));
  const allAssignments: number[] = [];
  allAssignments.length = len;

  for (let i = 0; i < len; i++) {
    const pt = {
      r: pixelData[i * 4],
      g: pixelData[i * 4 + 1],
      b: pixelData[i * 4 + 2],
    };
    let bestIndex = 0;
    let minDist = Infinity;
    for (let k = 0; k < centroids.length; k++) {
      const d = colorDistance(pt, centroids[k]);
      if (d < minDist) {
        minDist = d;
        bestIndex = k;
      }
    }
    allAssignments[i] = bestIndex;
  }

  return {
    colors: finalColors,
    assignments: allAssignments,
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
 * Greedily merges contiguous pixel runs into 2D rectangles to optimize the 3D model.
 * This is 100% watertight, avoids self-intersections, and produces highly efficient geometry.
 */
export interface QuantizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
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
