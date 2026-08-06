import * as THREE from 'three';
import {
  ColorSpec,
  ImageSettings,
  getExcludedPixels,
  traceBinaryContours,
  simplifyPolygon,
  getPolygonArea,
  isPointInPolygon,
  getOutlineMask
} from './imageProcessor';

/**
 * Creates a highly-optimized THREE.BufferGeometry representing a set of 3D boxes.
 * This runs entirely in a single draw call, avoiding any performance lag even with thousands of blocks.
 */
export function createMergedBoxesGeometry(
  rects: { x: number; y: number; w: number; h: number }[],
  imgWidth: number,
  imgHeight: number,
  scaleX: number,
  scaleY: number,
  zStart: number,
  zEnd: number
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  if (rects.length === 0) return geometry;

  const numBoxes = rects.length;
  const verticesPerBox = 8;
  const indicesPerBox = 36;

  const positions = new Float32Array(numBoxes * verticesPerBox * 3);
  const normals = new Float32Array(numBoxes * verticesPerBox * 3);
  const indices = new Uint32Array(numBoxes * indicesPerBox);

  const zMin = zStart;
  const zMax = zEnd;

  for (let i = 0; i < numBoxes; i++) {
    const rect = rects[i];

    // Compute dimensions and positions in centered 3D space
    const xMin = (rect.x - imgWidth / 2) * scaleX;
    const xMax = (rect.x + rect.w - imgWidth / 2) * scaleX;
    const yMax = -(rect.y - imgHeight / 2) * scaleY;
    const yMin = -(rect.y + rect.h - imgHeight / 2) * scaleY;

    const vOffset = i * verticesPerBox;
    const pOffset = vOffset * 3;

    // 8 Vertices of the box
    // Bottom 4 vertices (Z = zMin)
    positions[pOffset + 0] = xMin;  positions[pOffset + 1] = yMin;  positions[pOffset + 2] = zMin; // 0
    positions[pOffset + 3] = xMax;  positions[pOffset + 4] = yMin;  positions[pOffset + 5] = zMin; // 1
    positions[pOffset + 6] = xMax;  positions[pOffset + 7] = yMax;  positions[pOffset + 8] = zMin; // 2
    positions[pOffset + 9] = xMin;  positions[pOffset + 10] = yMax; positions[pOffset + 11] = zMin; // 3

    // Top 4 vertices (Z = zMax)
    positions[pOffset + 12] = xMin; positions[pOffset + 13] = yMin; positions[pOffset + 14] = zMax; // 4
    positions[pOffset + 15] = xMax; positions[pOffset + 16] = yMin; positions[pOffset + 17] = zMax; // 5
    positions[pOffset + 18] = xMax; positions[pOffset + 19] = yMax; positions[pOffset + 20] = zMax; // 6
    positions[pOffset + 21] = xMin; positions[pOffset + 22] = yMax; positions[pOffset + 23] = zMax; // 7

    // Normals (simple radial/axial approximation, will compute proper face normals via Three.js computeVertexNormals)
    // We can initialize them as 0 and let Three.js calculate smooth or flat face normals.

    // 12 Triangles (36 Indices) for a closed solid box
    const iOffset = i * indicesPerBox;

    // Bottom Face (Looking down)
    indices[iOffset + 0] = vOffset + 0; indices[iOffset + 1] = vOffset + 2; indices[iOffset + 2] = vOffset + 1;
    indices[iOffset + 3] = vOffset + 0; indices[iOffset + 4] = vOffset + 3; indices[iOffset + 5] = vOffset + 2;

    // Top Face (Looking up)
    indices[iOffset + 6] = vOffset + 4; indices[iOffset + 7] = vOffset + 5; indices[iOffset + 8] = vOffset + 6;
    indices[iOffset + 9] = vOffset + 4; indices[iOffset + 10] = vOffset + 6; indices[iOffset + 11] = vOffset + 7;

    // Front Face (Y = yMin)
    indices[iOffset + 12] = vOffset + 0; indices[iOffset + 13] = vOffset + 1; indices[iOffset + 14] = vOffset + 5;
    indices[iOffset + 15] = vOffset + 0; indices[iOffset + 16] = vOffset + 5; indices[iOffset + 17] = vOffset + 4;

    // Right Face (X = xMax)
    indices[iOffset + 18] = vOffset + 1; indices[iOffset + 19] = vOffset + 2; indices[iOffset + 20] = vOffset + 6;
    indices[iOffset + 21] = vOffset + 1; indices[iOffset + 22] = vOffset + 6; indices[iOffset + 23] = vOffset + 5;

    // Back Face (Y = yMax)
    indices[iOffset + 24] = vOffset + 2; indices[iOffset + 25] = vOffset + 3; indices[iOffset + 26] = vOffset + 7;
    indices[iOffset + 27] = vOffset + 2; indices[iOffset + 28] = vOffset + 7; indices[iOffset + 29] = vOffset + 6;

    // Left Face (X = xMin)
    indices[iOffset + 30] = vOffset + 3; indices[iOffset + 31] = vOffset + 0; indices[iOffset + 32] = vOffset + 4;
    indices[iOffset + 33] = vOffset + 3; indices[iOffset + 34] = vOffset + 4; indices[iOffset + 35] = vOffset + 7;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  // Compute exact flat face normals for perfect rendering in Three.js and slicers
  geometry.computeVertexNormals();

  return geometry;
}

/**
 * Builds the complete multi-mesh 3D Model Group.
 * This returns a THREE.Group containing separate meshes for each active color,
 * plus an optional Base Plate mesh.
 */
export function generate3DModelGroup(
  assignments: number[],
  colors: ColorSpec[],
  width: number,
  height: number,
  settings: ImageSettings,
  basePlateColor: string = '#334155' // default slate-700
): { group: THREE.Group; meshes: { mesh: THREE.Mesh; hex: string; name: string }[] } {
  const group = new THREE.Group();
  const meshesList: { mesh: THREE.Mesh; hex: string; name: string }[] = [];

  // Calculate separate scaling factors for X and Y dimensions
  const scaleX = settings.widthMM / width;
  const scaleY = settings.heightMM / height;

  // Calculate excluded background pixels mask
  const excluded = getExcludedPixels(assignments, colors, width, height, settings.smartBackgroundRemoval);

  // Track base offset for extrusion
  const baseOffset = settings.basePlateEnabled ? settings.basePlateThickness : 0;

  // 1. Add Base Plate if enabled
  if (settings.basePlateEnabled && settings.basePlateThickness > 0) {
    const baseWidth = settings.widthMM;
    const baseHeight = settings.heightMM;
    const baseGeo = new THREE.BoxGeometry(baseWidth, baseHeight, settings.basePlateThickness);

    const baseMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(basePlateColor),
      roughness: 0.5,
      metalness: 0.1,
    });

    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    // BoxGeometry is centered, so we adjust its position so the bottom of the base is at Z = 0
    baseMesh.position.set(0, 0, settings.basePlateThickness / 2);
    baseMesh.name = "BasePlate";

    group.add(baseMesh);
    meshesList.push({
      mesh: baseMesh,
      hex: basePlateColor,
      name: "Base Plate",
    });
  }

  // Calculate boundary outline mask if enabled
  const outlineMask = settings.outlineEnabled
    ? getOutlineMask(assignments, colors, width, height, settings)
    : null;

  // Determine colors to process. If smartBackgroundRemoval is enabled, we process all colors
  // because inactive colors might have non-excluded contiguous inner details that should be printed.
  const colorsToProcess = colors
    .map((c, i) => ({ ...c, originalIdx: i }))
    .filter((c) => settings.smartBackgroundRemoval || c.active);

  // 2. Generate meshes for each processed color using Marching Squares + THREE.ExtrudeGeometry
  colorsToProcess.forEach((spec, activeIdx) => {
    // A. Generate a binary mask for this color
    const mask = new Uint8Array(width * height);
    let maskPixelCount = 0;
    for (let i = 0; i < assignments.length; i++) {
      if (assignments[i] === spec.originalIdx && excluded[i] === 0) {
        if (outlineMask && outlineMask[i] === 1) {
          continue; // subtract outline pixels from individual color regions
        }
        mask[i] = 1;
        maskPixelCount++;
      }
    }

    if (maskPixelCount === 0) return;

    // B. Trace binary contours
    const contours = traceBinaryContours(mask, width, height);
    if (contours.length === 0) return;

    // C. Group contours into outer loops and holes
    const outers: { points: { x: number; y: number }[]; area: number }[] = [];
    const holes: { points: { x: number; y: number }[]; area: number }[] = [];

    contours.forEach((contour) => {
      const area = getPolygonArea(contour.points);
      if (area > 0) {
        outers.push({ points: contour.points, area });
      } else if (area < 0) {
        holes.push({ points: contour.points, area });
      }
    });

    // Sort outers by area descending to process largest first
    outers.sort((a, b) => b.area - a.area);

    // Map each hole to its parent outer contour (which is the smallest outer contour that contains it)
    const outerWithHoles = outers.map((outer) => ({
      outer: outer.points,
      holes: [] as { x: number; y: number }[][],
    }));

    holes.forEach((hole) => {
      // Find the smallest outer contour that contains the first point of the hole
      const firstPoint = hole.points[0];
      let bestOuterIdx = -1;
      let minOuterArea = Infinity;

      outers.forEach((outer, idx) => {
        if (isPointInPolygon(firstPoint, outer.points)) {
          if (outer.area < minOuterArea) {
            minOuterArea = outer.area;
            bestOuterIdx = idx;
          }
        }
      });

      if (bestOuterIdx !== -1) {
        outerWithHoles[bestOuterIdx].holes.push(hole.points);
      }
    });

    // D. Create THREE.Shape objects
    const shapes: THREE.Shape[] = [];

    outerWithHoles.forEach(({ outer, holes: shapeHoles }) => {
      // Simplify the outer contour
      const simplifiedOuter = simplifyPolygon(outer, settings.edgeSmoothing);
      if (simplifiedOuter.length < 3) return;

      const shape = new THREE.Shape();
      // Translate to centered coordinates
      const startX = (simplifiedOuter[0].x - width / 2) * scaleX;
      const startY = -(simplifiedOuter[0].y - height / 2) * scaleY;
      shape.moveTo(startX, startY);

      for (let i = 1; i < simplifiedOuter.length; i++) {
        const px = (simplifiedOuter[i].x - width / 2) * scaleX;
        const py = -(simplifiedOuter[i].y - height / 2) * scaleY;
        shape.lineTo(px, py);
      }
      shape.closePath();

      // Add holes
      shapeHoles.forEach((hole) => {
        const simplifiedHole = simplifyPolygon(hole, settings.edgeSmoothing);
        if (simplifiedHole.length < 3) return;

        const path = new THREE.Path();
        const holeStartX = (simplifiedHole[0].x - width / 2) * scaleX;
        const holeStartY = -(simplifiedHole[0].y - height / 2) * scaleY;
        path.moveTo(holeStartX, holeStartY);

        for (let i = 1; i < simplifiedHole.length; i++) {
          const px = (simplifiedHole[i].x - width / 2) * scaleX;
          const py = -(simplifiedHole[i].y - height / 2) * scaleY;
          path.lineTo(px, py);
        }
        path.closePath();
        shape.holes.push(path);
      });

      shapes.push(shape);
    });

    if (shapes.length === 0) return;

    // E. Determine Extrusion Depth & Z positions
    let extrusionDepth = settings.thickness;
    let zPosition = baseOffset;

    if (!settings.puzzleMode) {
      // Stacked Mode: offset Z-position of each layer sequentially so colors stack on top of each other.
      // Every layer gets equal thickness, or stacked sequentially up to total defined thickness.
      const layerCount = colorsToProcess.length;
      extrusionDepth = settings.thickness / layerCount;
      zPosition = baseOffset + activeIdx * extrusionDepth;
    }

    const extrudeSettings = {
      depth: extrusionDepth,
      bevelEnabled: false,
      steps: 1,
    };

    const geometry = new THREE.ExtrudeGeometry(shapes, extrudeSettings);

    // Shift geometry vertically by zPosition along Z-axis
    geometry.translate(0, 0, zPosition);

    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.hex),
      roughness: 0.6,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `ColorPart_${activeIdx}_${spec.hex.replace('#', '')}`;

    group.add(mesh);
    meshesList.push({
      mesh,
      hex: spec.hex,
      name: `Color Part ${activeIdx + 1} (${spec.hex})`,
    });
  });

  // 3. Generate a separate mesh for the boundary outline if enabled and pixels exist
  if (outlineMask) {
    let outlinePixelCount = 0;
    for (let i = 0; i < outlineMask.length; i++) {
      if (outlineMask[i] === 1) outlinePixelCount++;
    }

    if (outlinePixelCount > 0) {
      // A. Trace contours of the outline mask
      const contours = traceBinaryContours(outlineMask, width, height);
      if (contours.length > 0) {
        // B. Group contours into outer loops and holes
        const outers: { points: { x: number; y: number }[]; area: number }[] = [];
        const holes: { points: { x: number; y: number }[]; area: number }[] = [];

        contours.forEach((contour) => {
          const area = getPolygonArea(contour.points);
          if (area > 0) {
            outers.push({ points: contour.points, area });
          } else if (area < 0) {
            holes.push({ points: contour.points, area });
          }
        });

        // Sort outers by area descending to process largest first
        outers.sort((a, b) => b.area - a.area);

        // Map each hole to its parent outer contour
        const outerWithHoles = outers.map((outer) => ({
          outer: outer.points,
          holes: [] as { x: number; y: number }[][],
        }));

        holes.forEach((hole) => {
          const firstPoint = hole.points[0];
          let bestOuterIdx = -1;
          let minOuterArea = Infinity;

          outers.forEach((outer, idx) => {
            if (isPointInPolygon(firstPoint, outer.points)) {
              if (outer.area < minOuterArea) {
                minOuterArea = outer.area;
                bestOuterIdx = idx;
              }
            }
          });

          if (bestOuterIdx !== -1) {
            outerWithHoles[bestOuterIdx].holes.push(hole.points);
          }
        });

        // C. Create Shape objects for the outline
        const shapes: THREE.Shape[] = [];

        outerWithHoles.forEach(({ outer, holes: shapeHoles }) => {
          // Simplify the outer contour
          const simplifiedOuter = simplifyPolygon(outer, settings.edgeSmoothing);
          if (simplifiedOuter.length < 3) return;

          const shape = new THREE.Shape();
          // Translate to centered coordinates
          const startX = (simplifiedOuter[0].x - width / 2) * scaleX;
          const startY = -(simplifiedOuter[0].y - height / 2) * scaleY;
          shape.moveTo(startX, startY);

          for (let i = 1; i < simplifiedOuter.length; i++) {
            const px = (simplifiedOuter[i].x - width / 2) * scaleX;
            const py = -(simplifiedOuter[i].y - height / 2) * scaleY;
            shape.lineTo(px, py);
          }
          shape.closePath();

          // Add holes
          shapeHoles.forEach((hole) => {
            const simplifiedHole = simplifyPolygon(hole, settings.edgeSmoothing);
            if (simplifiedHole.length < 3) return;

            const path = new THREE.Path();
            const holeStartX = (simplifiedHole[0].x - width / 2) * scaleX;
            const holeStartY = -(simplifiedHole[0].y - height / 2) * scaleY;
            path.moveTo(holeStartX, holeStartY);

            for (let i = 1; i < simplifiedHole.length; i++) {
              const px = (simplifiedHole[i].x - width / 2) * scaleX;
              const py = -(simplifiedHole[i].y - height / 2) * scaleY;
              path.lineTo(px, py);
            }
            path.closePath();
            shape.holes.push(path);
          });

          shapes.push(shape);
        });

        if (shapes.length > 0) {
          // The outline is extruded the full height from the base offset to the top
          const extrusionDepth = settings.thickness;
          const zPosition = baseOffset;

          const extrudeSettings = {
            depth: extrusionDepth,
            bevelEnabled: false,
            steps: 1,
          };

          const geometry = new THREE.ExtrudeGeometry(shapes, extrudeSettings);
          geometry.translate(0, 0, zPosition);

          const material = new THREE.MeshStandardMaterial({
            color: new THREE.Color(settings.outlineColor),
            roughness: 0.6,
            metalness: 0.1,
            side: THREE.DoubleSide,
          });

          const mesh = new THREE.Mesh(geometry, material);
          mesh.name = "Boundary_Outline";

          group.add(mesh);
          meshesList.push({
            mesh,
            hex: settings.outlineColor,
            name: "Boundary Outline",
          });
        }
      }
    }
  }

  return { group, meshes: meshesList };
}
