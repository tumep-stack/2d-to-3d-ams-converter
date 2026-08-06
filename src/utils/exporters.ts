import * as THREE from 'three';
import JSZip from 'jszip';

/**
 * Generates a binary STL file from a list of THREE.Mesh objects.
 * This is written in high-performance pure JS, ensuring maximum reliability and compatibility.
 */
export function exportToBinarySTL(meshes: { mesh: THREE.Mesh; name: string }[]): Blob {
  let totalTriangles = 0;

  // Calculate total triangles
  meshes.forEach(({ mesh }) => {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;

    const idx = geo.getIndex();
    if (idx) {
      totalTriangles += idx.count / 3;
    } else {
      totalTriangles += pos.count / 3;
    }
  });

  // Calculate buffer size:
  // 80 bytes header
  // 4 bytes number of triangles
  // For each triangle:
  //   12 bytes normal (3 * float32)
  //   36 bytes vertices (3 * 3 * float32)
  //   2 bytes attribute byte count
  //   Total per triangle = 50 bytes
  const bufferSize = 80 + 4 + totalTriangles * 50;
  const buffer = new ArrayBuffer(bufferSize);
  const view = new DataView(buffer);

  // 1. Write Header (80 bytes empty or descriptive)
  const headerText = "STL exported from Multi-Color 2D-to-3D Generator";
  for (let i = 0; i < Math.min(headerText.length, 80); i++) {
    view.setUint8(i, headerText.charCodeAt(i));
  }

  // 2. Write number of triangles (4 bytes at offset 80)
  view.setUint32(80, totalTriangles, true);

  let offset = 84;
  const tempV1 = new THREE.Vector3();
  const tempV2 = new THREE.Vector3();
  const tempV3 = new THREE.Vector3();
  const normal = new THREE.Vector3();

  meshes.forEach(({ mesh }) => {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;

    const matrix = mesh.matrix;
    const idx = geo.getIndex();

    if (idx) {
      const idxCount = idx.count;
      for (let i = 0; i < idxCount; i += 3) {
        const i1 = idx.getX(i);
        const i2 = idx.getX(i + 1);
        const i3 = idx.getX(i + 2);

        // Get vertices and apply mesh transformations
        tempV1.set(pos.getX(i1), pos.getY(i1), pos.getZ(i1)).applyMatrix4(matrix);
        tempV2.set(pos.getX(i2), pos.getY(i2), pos.getZ(i2)).applyMatrix4(matrix);
        tempV3.set(pos.getX(i3), pos.getY(i3), pos.getZ(i3)).applyMatrix4(matrix);

        // Calculate face normal
        const cb = new THREE.Vector3().subVectors(tempV3, tempV2);
        const ab = new THREE.Vector3().subVectors(tempV1, tempV2);
        normal.crossVectors(cb, ab).normalize();

        // Write Normal
        view.setFloat32(offset, normal.x, true);
        view.setFloat32(offset + 4, normal.y, true);
        view.setFloat32(offset + 8, normal.z, true);

        // Write Vertex 1
        view.setFloat32(offset + 12, tempV1.x, true);
        view.setFloat32(offset + 16, tempV1.y, true);
        view.setFloat32(offset + 20, tempV1.z, true);

        // Write Vertex 2
        view.setFloat32(offset + 24, tempV2.x, true);
        view.setFloat32(offset + 28, tempV2.y, true);
        view.setFloat32(offset + 32, tempV2.z, true);

        // Write Vertex 3
        view.setFloat32(offset + 36, tempV3.x, true);
        view.setFloat32(offset + 40, tempV3.y, true);
        view.setFloat32(offset + 44, tempV3.z, true);

        // Attribute byte count (2 bytes = 0)
        view.setUint16(offset + 48, 0, true);

        offset += 50;
      }
    } else {
      const posCount = pos.count;
      for (let i = 0; i < posCount; i += 3) {
        tempV1.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(matrix);
        tempV2.set(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)).applyMatrix4(matrix);
        tempV3.set(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)).applyMatrix4(matrix);

        // Calculate face normal
        const cb = new THREE.Vector3().subVectors(tempV3, tempV2);
        const ab = new THREE.Vector3().subVectors(tempV1, tempV2);
        normal.crossVectors(cb, ab).normalize();

        // Write Normal
        view.setFloat32(offset, normal.x, true);
        view.setFloat32(offset + 4, normal.y, true);
        view.setFloat32(offset + 8, normal.z, true);

        // Write Vertex 1
        view.setFloat32(offset + 12, tempV1.x, true);
        view.setFloat32(offset + 16, tempV1.y, true);
        view.setFloat32(offset + 20, tempV1.z, true);

        // Write Vertex 2
        view.setFloat32(offset + 24, tempV2.x, true);
        view.setFloat32(offset + 28, tempV2.y, true);
        view.setFloat32(offset + 32, tempV2.z, true);

        // Write Vertex 3
        view.setFloat32(offset + 36, tempV3.x, true);
        view.setFloat32(offset + 40, tempV3.y, true);
        view.setFloat32(offset + 44, tempV3.z, true);

        // Attribute byte count
        view.setUint16(offset + 48, 0, true);

        offset += 50;
      }
    }
  });

  return new Blob([buffer], { type: "application/octet-stream" });
}

/**
 * Generates a production-ready, fully functional multi-part 3MF package.
 * This ZIP container includes XML files specifying color metadata and separate meshes
 * that sit under a single 3D object components group, fully readable by OrcaSlicer, PrusaSlicer, and other compatible slicers.
 */
export async function exportToMultiPart3MF(
  meshes: { mesh: THREE.Mesh; hex: string; name: string }[]
): Promise<Blob> {
  const zip = new JSZip();

  // 1. [Content_Types].xml
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;
  zip.file("[Content_Types].xml", contentTypesXml);

  // 2. _rels/.rels
  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;
  zip.folder("_rels")?.file(".rels", relsXml);

  // 3. 3D/3dmodel.model (Core model logic and resources)
  let modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
  <metadata name="Application">Multi-Color 2D-to-3D Generator</metadata>
  <resources>
    <basematerials id="1">
`;

  // Define base materials with RGB colors (plus FF for Alpha)
  meshes.forEach((m) => {
    const alphaHex = m.hex.toUpperCase() + "FF";
    modelXml += `      <base name="${m.name.replace(/"/g, '')}" displaycolor="${alphaHex}" />\n`;
  });

  modelXml += `    </basematerials>\n\n`;

  // Add individual mesh objects
  const objectIds: number[] = [];
  let currentObjectId = 2;

  meshes.forEach((m, meshIdx) => {
    const geo = m.mesh.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;

    const matrix = m.mesh.matrix;
    const idx = geo.getIndex();

    modelXml += `    <object id="${currentObjectId}" name="${m.name.replace(/[^a-zA-Z0-9_]/g, '_')}" type="model" materialid="1" matindex="${meshIdx}">\n`;
    modelXml += `      <mesh>\n`;
    modelXml += `        <vertices>\n`;

    // Extract vertices and apply mesh positioning/scaling matrix
    const tempV = new THREE.Vector3();
    const posCount = pos.count;
    for (let j = 0; j < posCount; j++) {
      tempV.set(pos.getX(j), pos.getY(j), pos.getZ(j)).applyMatrix4(matrix);
      // Format to 4 decimal places for precision and compactness
      modelXml += `          <vertex x="${tempV.x.toFixed(4)}" y="${tempV.y.toFixed(4)}" z="${tempV.z.toFixed(4)}" />\n`;
    }
    modelXml += `        </vertices>\n`;
    modelXml += `        <triangles>\n`;

    // Extract triangles
    if (idx) {
      const idxCount = idx.count;
      for (let j = 0; j < idxCount; j += 3) {
        modelXml += `          <triangle v1="${idx.getX(j)}" v2="${idx.getX(j + 1)}" v3="${idx.getX(j + 2)}" />\n`;
      }
    } else {
      for (let j = 0; j < posCount; j += 3) {
        modelXml += `          <triangle v1="${j}" v2="${j + 1}" v3="${j + 2}" />\n`;
      }
    }

    modelXml += `        </triangles>\n`;
    modelXml += `      </mesh>\n`;
    modelXml += `    </object>\n\n`;

    objectIds.push(currentObjectId);
    currentObjectId++;
  });

  // Create the master assembly object
  const assemblyId = currentObjectId;
  modelXml += `    <object id="${assemblyId}" type="model">\n`;
  modelXml += `      <components>\n`;
  objectIds.forEach((id) => {
    modelXml += `        <component objectid="${id}" />\n`;
  });
  modelXml += `      </components>\n`;
  modelXml += `    </object>\n`;

  modelXml += `  </resources>\n`;
  modelXml += `  <build>\n`;
  modelXml += `    <item objectid="${assemblyId}" />\n`;
  modelXml += `  </build>\n`;
  modelXml += `</model>\n`;

  zip.folder("3D")?.file("3dmodel.model", modelXml);

  // Generate ZIP blob
  return await zip.generateAsync({ type: "blob" });
}
