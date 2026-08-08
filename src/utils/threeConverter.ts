import * as THREE from 'three';
import * as ClipperLib from 'clipper-lib';
import {
  ColorSpec,
  ImageSettings,
  getExcludedPixels,
  traceBinaryContours,
  simplifyPolygon,
  getOutlineMask,
  extractMaskRectangles,
  applyKeyringToPixels
} from './imageProcessor';

const CLIPPER_SCALE = 100000;

function createClipperCircle(cx: number, cy: number, rad: number, segments: number = 64): ClipperLib.Path {
  const path: ClipperLib.Path = [];
  for (let i = 0; i < segments; i++) {
    const angle = (i * Math.PI * 2) / segments;
    const x = cx + rad * Math.cos(angle);
    const y = cy + rad * Math.sin(angle);
    path.push({
      X: Math.round(x * CLIPPER_SCALE),
      Y: Math.round(y * CLIPPER_SCALE)
    });
  }
  return path;
}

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
  settings: ImageSettings
): { group: THREE.Group; meshes: { mesh: THREE.Mesh; hex: string; name: string }[] } {
  const group = new THREE.Group();
  const meshesList: { mesh: THREE.Mesh; hex: string; name: string }[] = [];

  // Calculate separate scaling factors for X and Y dimensions
  const scaleX = settings.widthMM / width;
  const scaleY = settings.heightMM / height;

  // Calculate excluded background pixels mask
  const rawExcluded = getExcludedPixels(assignments, colors, width, height, settings.smartBackgroundRemoval);

  // Apply keyring logic to pixels (cuts hole and adds reinforcing ring)
  const { modifiedAssignments, modifiedExcluded, nearestColorIdx } = applyKeyringToPixels(
    assignments,
    colors,
    width,
    height,
    settings,
    rawExcluded
  );

  // Track base offset for extrusion (base plate feature removed, so offset is 0)
  const baseOffset = 0;

  // Calculate boundary outline mask if enabled
  const outlineMask = settings.outlineEnabled
    ? getOutlineMask(modifiedAssignments, colors, width, height, settings, modifiedExcluded)
    : null;

  // Determine colors to process. If smartBackgroundRemoval is enabled, we process all colors
  // because inactive colors might have non-excluded contiguous inner details that should be printed.
  const colorsToProcess = colors
    .map((c, i) => ({ ...c, originalIdx: i }))
    .filter((c) => settings.smartBackgroundRemoval || c.active);

  // 2. Generate meshes for each processed color using Marching Squares + THREE.ExtrudeGeometry
  colorsToProcess.forEach((spec, activeIdx) => {
    // A. Generate a binary mask for this color (using solid raw assignments and excluded so we clip analytically)
    const mask = new Uint8Array(width * height);
    let maskPixelCount = 0;
    for (let i = 0; i < assignments.length; i++) {
      if (assignments[i] === spec.originalIdx && rawExcluded[i] === 0) {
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

    // C. Convert contours to high-precision scaled Clipper subject paths
    const subjectPaths: ClipperLib.Paths = [];
    contours.forEach((contour) => {
      const simplified = simplifyPolygon(contour.points, settings.edgeSmoothing);
      if (simplified.length < 3) return;

      const path: ClipperLib.Path = simplified.map((pt) => ({
        X: Math.round(((pt.x - width / 2) * scaleX) * CLIPPER_SCALE),
        Y: Math.round((-(pt.y - height / 2) * scaleY) * CLIPPER_SCALE)
      }));
      subjectPaths.push(path);
    });

    // D. If keyring is enabled, and this color is nearestColorIdx, union the reinforcing outer ring
    if (settings.keyringEnabled && spec.originalIdx === nearestColorIdx) {
      const r = settings.keyringDiameter / 2;
      const R = r + 0.8;
      const keyringRingPath = createClipperCircle(settings.keyringX, settings.keyringY, R, 64);
      subjectPaths.push(keyringRingPath);
    }

    // E. Perform exact boolean Clipper operation and self-intersection cleanup
    const clipper = new ClipperLib.Clipper();
    clipper.AddPaths(subjectPaths, ClipperLib.PolyType.ptSubject, true);

    if (settings.keyringEnabled) {
      const r = settings.keyringDiameter / 2;
      const keyringHolePath = createClipperCircle(settings.keyringX, settings.keyringY, r, 64);
      clipper.AddPath(keyringHolePath, ClipperLib.PolyType.ptClip, true);
    }

    const polyTree = new ClipperLib.PolyTree();
    const clipType = settings.keyringEnabled ? ClipperLib.ClipType.ctDifference : ClipperLib.ClipType.ctUnion;
    clipper.Execute(
      clipType,
      polyTree,
      ClipperLib.PolyFillType.pftEvenOdd,
      ClipperLib.PolyFillType.pftEvenOdd
    );

    // Clean up polygons to eliminate collinear points and self-intersections
    let solutionPaths = ClipperLib.Clipper.PolyTreeToPaths(polyTree);
    solutionPaths = ClipperLib.Clipper.CleanPolygons(solutionPaths, 0.05 * CLIPPER_SCALE);

    // Re-execute Union on cleaned paths to construct perfectly structured ExPolygons
    const cleanClipper = new ClipperLib.Clipper();
    cleanClipper.AddPaths(solutionPaths, ClipperLib.PolyType.ptSubject, true);
    const cleanPolyTree = new ClipperLib.PolyTree();
    cleanClipper.Execute(
      ClipperLib.ClipType.ctUnion,
      cleanPolyTree,
      ClipperLib.PolyFillType.pftEvenOdd,
      ClipperLib.PolyFillType.pftEvenOdd
    );

    const exPolys = ClipperLib.JS.PolyTreeToExPolygons(cleanPolyTree);

    // F. Map ExPolygons to THREE.Shape objects
    const shapes: THREE.Shape[] = [];
    exPolys.forEach((exPoly) => {
      const outer = exPoly.outer;
      if (outer.length < 3) return;

      const shape = new THREE.Shape();
      shape.moveTo(outer[0].X / CLIPPER_SCALE, outer[0].Y / CLIPPER_SCALE);
      for (let i = 1; i < outer.length; i++) {
        shape.lineTo(outer[i].X / CLIPPER_SCALE, outer[i].Y / CLIPPER_SCALE);
      }
      shape.closePath();

      exPoly.holes.forEach((hole) => {
        if (hole.length < 3) return;
        const path = new THREE.Path();
        path.moveTo(hole[0].X / CLIPPER_SCALE, hole[0].Y / CLIPPER_SCALE);
        for (let i = 1; i < hole.length; i++) {
          path.lineTo(hole[i].X / CLIPPER_SCALE, hole[i].Y / CLIPPER_SCALE);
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
    const rects = extractMaskRectangles(outlineMask, width, height);
    if (rects.length > 0) {
      const extrusionDepth = settings.thickness;
      const zPosition = baseOffset;

      const geometry = createMergedBoxesGeometry(
        rects,
        width,
        height,
        scaleX,
        scaleY,
        zPosition,
        zPosition + extrusionDepth
      );

      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(settings.outlineColor),
        roughness: 0.6,
        metalness: 0.1,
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

  return { group, meshes: meshesList };
}
