// Uploads typed vertex data to a WebGL array buffer.
function createArrayBuffer(gl, data, path) {
  const buffer = gl.createBuffer();
  if (!buffer) {
    throw new Error(`Unable to create a vertex buffer for ${path}`);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return buffer;
}

// Fetches an asset file and returns its text content.
async function fetchText(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Unable to load ${path}: HTTP ${response.status}`);
  }
  return response.text();
}

const crystalObjGroups = new Set([
  "EXPORT_CRYSTAL_|_central_faceted_gem.001_Crystal_|_eight_triangular_faces.002"
]);
const ringObjGroups = new Set([
  "EXPORT_Crystal_|_containment_ring_connected_to_four_pillars.001_Torus.046",
  "EXPORT_Crystal_|_containment_ring_cyan_inlay.001_Torus.047"
]);
const animatedObjGroups = new Set([...crystalObjGroups, ...ringObjGroups]);

// Keeps the shared OBJ vertex tables while selecting named Blender groups.
function selectObjGroups(objText, selectedGroups, includeSelected) {
  let includeCurrentGroup = false;
  // Keep the shared vertex tables and select only the named Blender object groups.
  return objText.split(/\r?\n/).filter((line) => {
    if (line.startsWith("g ")) {
      const isSelected = selectedGroups.has(line.slice(2).trim());
      includeCurrentGroup = isSelected === includeSelected;
      return includeCurrentGroup;
    }
    if (/^(v|vt|vn|mtllib)\s/.test(line)) {
      return true;
    }
    return includeCurrentGroup;
  }).join("\n");
}

// Parses an OBJ and its materials, then uploads its geometry to WebGL.
function createObjMesh(gl, objLoader, meshText, materialText, objPath, mtlPath) {
  const mesh = new objLoader.Mesh(meshText);
  // The local loader supports diffuse values and maps, but not these PBR directives.
  const supportedMtl = materialText
    .split(/\r?\n/)
    .filter((line) => {
      return !/^\s*(Ps|Pc|Pcr|aniso|anisor|map_Pm|map_Pr)\s+/.test(line);
    })
    .join("\n");
  const materialLibrary = new objLoader.MaterialLibrary(supportedMtl);
  mesh.addMaterialLibrary(materialLibrary);

  const positions = new Float32Array(mesh.vertices);
  const normals = new Float32Array(mesh.vertexNormals);
  const textureCoordinates = new Float32Array(mesh.textures);
  if (positions.length !== normals.length ||
      textureCoordinates.length !== positions.length / 3 * 2) {
    throw new Error(`OBJ attributes are incomplete for ${objPath}`);
  }

  const groups = mesh.indicesPerMaterial.map((indices, materialIndex) => {
    if (!indices.length) {
      return null;
    }

    const material = mesh.materialsByIndex[materialIndex];
    if (!material) {
      throw new Error(`Missing material ${mesh.materialNames[materialIndex]} in ${mtlPath}`);
    }

    const indexBuffer = gl.createBuffer();
    if (!indexBuffer) {
      throw new Error(`Unable to create an index buffer for ${objPath}`);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    return {
      indexBuffer,
      indexCount: indices.length,
      material
    };
  }).filter(Boolean);

  return {
    positionBuffer: createArrayBuffer(gl, positions, objPath),
    normalBuffer: createArrayBuffer(gl, normals, objPath),
    textureCoordinateBuffer: createArrayBuffer(gl, textureCoordinates, objPath),
    groups,
    mtlUrl: new URL(mtlPath, window.location.href).href
  };
}

// Fetches an OBJ and its material file before building the mesh.
async function loadObjAsset(gl, objLoader, objPath, mtlPath) {
  const [objText, mtlText] = await Promise.all([fetchText(objPath), fetchText(mtlPath)]);
  return createObjMesh(gl, objLoader, objText, mtlText, objPath, mtlPath);
}

// Loads an image.
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve(image);
    };
    image.onerror = () => {
      reject(new Error(`Unable to load texture: ${url}`));
    };
    image.src = url;
  });
}

// Uploads an image and configures it for use as a WebGL texture.
async function loadTexture(gl, url) {
  const image = await loadImage(url);
  const texture = gl.createTexture();
  if (!texture) {
    throw new Error(`Unable to create a texture for ${url}`);
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return texture;
}

// Loads the vault, door, crystal, and ring meshes and their textures.
export async function loadVaultAssets(gl, objLoader) {
  const [staticObjText, staticMtlText, doorMesh] = await Promise.all([
    fetchText("Material+Obj/Vault_Static.obj"),
    fetchText("Material+Obj/Vault_Static.mtl"),
    loadObjAsset(gl, objLoader, "Material+Obj/Vault_Door.obj", "Material+Obj/Vault_Door.mtl")
  ]);
  const staticMesh = createObjMesh(
    gl,
    objLoader,
    selectObjGroups(staticObjText, animatedObjGroups, false),
    staticMtlText,
    "Material+Obj/Vault_Static.obj",
    "Material+Obj/Vault_Static.mtl"
  );
  const crystalMesh = createObjMesh(
    gl,
    objLoader,
    selectObjGroups(staticObjText, crystalObjGroups, true),
    staticMtlText,
    "Material+Obj/Vault_Static.obj",
    "Material+Obj/Vault_Static.mtl"
  );
  const ringMesh = createObjMesh(
    gl,
    objLoader,
    selectObjGroups(staticObjText, ringObjGroups, true),
    staticMtlText,
    "Material+Obj/Vault_Static.obj",
    "Material+Obj/Vault_Static.mtl"
  );

  const textureCache = new Map();
  for (const mesh of [staticMesh, crystalMesh, ringMesh, doorMesh]) {
    for (const group of mesh.groups) {
      const diffuseMap = group.material.mapDiffuse;
      if (!diffuseMap || !diffuseMap.filename) {
        continue;
      }

      const url = new URL(diffuseMap.filename, mesh.mtlUrl).href;
      if (!textureCache.has(url)) {
        textureCache.set(url, loadTexture(gl, url));
      }

      group.diffuseTexture = await textureCache.get(url);
    }
  }

  return { staticMesh, crystalMesh, ringMesh, doorMesh };
}
