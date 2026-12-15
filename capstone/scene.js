import { loadVaultAssets } from "./ObjAndMaterialHandler.js";

if (!window.OBJ || typeof window.OBJ.Mesh !== "function") {
  throw new Error("The WebGL OBJ loader failed to load.");
}

const canvas = document.getElementById("scene");
if (!canvas) {
  throw new Error("anvas is missing from index.html.");
}

const gl = canvas.getContext("webgl2");
if (!gl) {
  throw new Error("needs a browser with WebGL2 support.");
}

const vertexShaderSource = `#version 300 es
  in vec3 position;
  in vec3 color;
  in vec3 normal;
  in vec2 textureCoordinate;
  uniform mat4 mvp;
  uniform mat4 modelMatrix;
  uniform vec3 tint;
  out vec3 faceColor;
  out vec3 worldPosition;
  out vec3 worldNormal;
  out vec2 uv;

  void main() {
    vec4 transformedPosition = modelMatrix * vec4(position, 1.0);
    gl_Position = mvp * vec4(position, 1.0);
    faceColor = color * tint;
    worldPosition = transformedPosition.xyz;
    // The model uses uniform scaling and rotation, so this keeps normal directions correct.
    worldNormal = normalize(mat3(modelMatrix) * normal);
    uv = textureCoordinate;
  }
`;

const fragmentShaderSource = `#version 300 es
  precision highp float;
  in vec3 faceColor;
  in vec3 worldPosition;
  in vec3 worldNormal;
  in vec2 uv;
  uniform vec3 lightPosition;
  uniform vec3 lightColor;
  uniform vec3 cameraPosition;
  uniform bool useDiffuseMap;
  uniform sampler2D diffuseMap;
  uniform float alpha;
  uniform float brightness;
  out vec4 outputColor;

  void main() {
    vec3 normal = normalize(worldNormal);
    vec3 lightOffset = lightPosition - worldPosition;
    float lightDistanceSquared = dot(lightOffset, lightOffset);
    vec3 lightDirection = normalize(lightOffset);
    vec3 viewDirection = normalize(cameraPosition - worldPosition);
    vec3 halfwayDirection = normalize(lightDirection + viewDirection);
    float diffuse = max(dot(normal, lightDirection), 0.0);
    vec3 baseColor = faceColor;
    if (useDiffuseMap) {
      baseColor *= texture(diffuseMap, uv).rgb;
    }
    float specular = diffuse > 0.0
      ? pow(max(dot(normal, halfwayDirection), 0.0), 32.0) * 0.22
      : 0.0;
    float attenuation = 1.0 / (1.0 + lightDistanceSquared * 0.35);
    vec3 lighting = vec3(0.24) + lightColor * vec3(0.76 * diffuse * attenuation);
    outputColor = vec4(
      (baseColor * lighting + specular * lightColor * attenuation) * brightness,
      alpha
    );
  }
`;

// Compiles one WebGL shader from its source text.
function createShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`Shader compilation failed: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

// Links the vertex and fragment shaders into a WebGL program.
function createProgram() {
  const program = gl.createProgram();
  if (!program) {
    throw new Error("Unable to create the WebGL program.");
  }

  const vertexShader = createShader(gl.VERTEX_SHADER, vertexShaderSource);
  const fragmentShader = createShader(gl.FRAGMENT_SHADER, fragmentShaderSource);
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program linking failed: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

const SCANNER_SEGMENTS = 48;
const SCANNER_VERTEX_COUNT = SCANNER_SEGMENTS * 3;

// Makes the scanner circle from triangle vertices.
function makeScannerCircle() {
  const vertices = [];

  for (let i = 0; i < SCANNER_SEGMENTS; i++) {
    const startAngle = (i / SCANNER_SEGMENTS) * Math.PI * 2;
    const endAngle = ((i + 1) / SCANNER_SEGMENTS) * Math.PI * 2;
    const center = [0, 0, 0];
    const startPoint = [Math.cos(startAngle), 0, Math.sin(startAngle)];
    const endPoint = [Math.cos(endAngle), 0, Math.sin(endAngle)];
    const triangle = [
      [center, [0.5, 0.5]],
      [startPoint, [0.5 + Math.cos(startAngle) * 0.5, 0.5 + Math.sin(startAngle) * 0.5]],
      [endPoint, [0.5 + Math.cos(endAngle) * 0.5, 0.5 + Math.sin(endAngle) * 0.5]]
    ];

    for (const [point, uv] of triangle) {
      vertices.push(...point, 0.12, 0.85, 0.9, 0, 1, 0, ...uv);
    }
  }

  return new Float32Array(vertices);
}

// Builds a perspective projection matrix for the camera.
function perspective(fov, aspect, near, far) {
  const focalLength = 1 / Math.tan(fov / 2);
  const range = 1 / (near - far);
  return new Float32Array([
    focalLength / aspect, 0, 0, 0,
    0, focalLength, 0, 0,
    0, 0, (near + far) * range, -1,
    0, 0, 2 * near * far * range, 0
  ]);
}

// Makes a matrix that moves an object.
function translation(x, y, z) {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    x, y, z, 1
  ]);
}

// Makes a matrix that changes an object's size.
function scaling(x, y, z) {
  return new Float32Array([
    x, 0, 0, 0,
    0, y, 0, 0,
    0, 0, z, 0,
    0, 0, 0, 1
  ]);
}

// Makes a matrix that rotates around the X axis.
function rotationX(angle) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return new Float32Array([
    1, 0, 0, 0,
    0, cosine, sine, 0,
    0, -sine, cosine, 0,
    0, 0, 0, 1
  ]);
}

// Makes a matrix that rotates around the Y axis.
function rotationY(angle) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return new Float32Array([
    cosine, 0, -sine, 0,
    0, 1, 0, 0,
    sine, 0, cosine, 0,
    0, 0, 0, 1
  ]);
}

// Multiplies two column-major 4x4 matrices.
function multiply(a, b) {
  const result = new Float32Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) {
        result[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
      }
    }
  }
  return result;
}

// Moves a point through a 4x4 matrix.
function transformPoint(matrix, point) {
  const [x, y, z] = point;
  return [
    matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]
  ];
}

const program = createProgram();
const locations = {
  position: gl.getAttribLocation(program, "position"),
  color: gl.getAttribLocation(program, "color"),
  normal: gl.getAttribLocation(program, "normal"),
  uv: gl.getAttribLocation(program, "textureCoordinate"),
  mvp: gl.getUniformLocation(program, "mvp"),
  model: gl.getUniformLocation(program, "modelMatrix"),
  tint: gl.getUniformLocation(program, "tint"),
  light: gl.getUniformLocation(program, "lightPosition"),
  lightColor: gl.getUniformLocation(program, "lightColor"),
  camera: gl.getUniformLocation(program, "cameraPosition"),
  useMap: gl.getUniformLocation(program, "useDiffuseMap"),
  diffuseMap: gl.getUniformLocation(program, "diffuseMap"),
  alpha: gl.getUniformLocation(program, "alpha"),
  brightness: gl.getUniformLocation(program, "brightness")
};

// Uploads scene vertex data to a WebGL buffer.
function createVertexBuffer(data) {
  const buffer = gl.createBuffer();
  if (!buffer) {
    throw new Error("Unable to create a scene vertex buffer.");
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return buffer;
}

// Scene vertices interleave position, color, normal, and UV attributes.
const SCENE_VERTEX_STRIDE = 11 * Float32Array.BYTES_PER_ELEMENT;
const CRYSTAL_FACE_DIRECTIONS = [
  [1, -1, -1],
  [-1, -1, 1],
  [1, 1, -1],
  [-1, 1, 1],
  [-1, -1, -1],
  [1, -1, 1],
  [-1, 1, -1],
  [1, 1, 1]
];

// Connects the scene vertex attributes to the active buffer.
function bindVertexBuffer(buffer) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(locations.position);
  gl.enableVertexAttribArray(locations.color);
  gl.enableVertexAttribArray(locations.normal);
  gl.enableVertexAttribArray(locations.uv);
  gl.vertexAttribPointer(locations.position, 3, gl.FLOAT, false, SCENE_VERTEX_STRIDE, 0);
  gl.vertexAttribPointer(locations.color, 3, gl.FLOAT, false, SCENE_VERTEX_STRIDE, 12);
  gl.vertexAttribPointer(locations.normal, 3, gl.FLOAT, false, SCENE_VERTEX_STRIDE, 24);
  gl.vertexAttribPointer(locations.uv, 2, gl.FLOAT, false, SCENE_VERTEX_STRIDE, 36);
}

// Connects a Blender mesh's buffers to the shader attributes.
function bindObjMesh(mesh) {
  gl.disableVertexAttribArray(locations.color);
  gl.vertexAttrib3f(locations.color, 1, 1, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.positionBuffer);
  gl.vertexAttribPointer(locations.position, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normalBuffer);
  gl.vertexAttribPointer(locations.normal, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.textureCoordinateBuffer);
  gl.vertexAttribPointer(locations.uv, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(locations.position);
  gl.enableVertexAttribArray(locations.normal);
  gl.enableVertexAttribArray(locations.uv);
}

// Draws each Blender material group with its diffuse color or texture.
function drawObjMesh(mesh, modelMatrix, viewProjection, brightness = 1) {
  bindObjMesh(mesh);
  gl.uniformMatrix4fv(locations.model, false, modelMatrix);
  gl.uniformMatrix4fv(locations.mvp, false, multiply(viewProjection, modelMatrix));
  gl.uniform1f(locations.alpha, 1);
  gl.uniform1f(locations.brightness, brightness);

  for (const group of mesh.groups) {
    gl.uniform3fv(locations.tint, group.material.diffuse);

    if (group.diffuseTexture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, group.diffuseTexture);
      gl.uniform1i(locations.diffuseMap, 0);
      gl.uniform1i(locations.useMap, 1);
    } else {
      gl.uniform1i(locations.useMap, 0);
    }

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, group.indexBuffer);
    gl.drawElements(gl.TRIANGLES, group.indexCount, gl.UNSIGNED_INT, 0);
  }
}

// Draws each of the crystal's eight OBJ triangles with its own model matrix.
function drawCrystalFaces(mesh, modelMatrix, viewProjection, separation, brightness) {
  bindObjMesh(mesh);
  gl.uniform1f(locations.alpha, 1);
  gl.uniform1f(locations.brightness, brightness);

  let faceIndex = 0;
  for (const group of mesh.groups) {
    gl.uniform3fv(locations.tint, group.material.diffuse);

    if (group.diffuseTexture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, group.diffuseTexture);
      gl.uniform1i(locations.diffuseMap, 0);
      gl.uniform1i(locations.useMap, 1);
    } else {
      gl.uniform1i(locations.useMap, 0);
    }

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, group.indexBuffer);
    for (let indexOffset = 0; indexOffset < group.indexCount; indexOffset += 3) {
      const direction = CRYSTAL_FACE_DIRECTIONS[faceIndex];
      if (!direction) {
        throw new Error("The crystal mesh contains more than eight triangular faces.");
      }

      const faceModel = multiply(
        modelMatrix,
        translation(
          direction[0] * separation * 0.7,
          direction[1] * separation * 0.7,
          direction[2] * separation * 0.7
        )
      );
      gl.uniformMatrix4fv(locations.model, false, faceModel);
      gl.uniformMatrix4fv(
        locations.mvp,
        false,
        multiply(viewProjection, faceModel)
      );
      gl.drawElements(
        gl.TRIANGLES,
        3,
        gl.UNSIGNED_INT,
        indexOffset * Uint32Array.BYTES_PER_ELEMENT
      );
      faceIndex++;
    }
  }

  if (faceIndex !== CRYSTAL_FACE_DIRECTIONS.length) {
    throw new Error(`Expected eight crystal faces but found ${faceIndex}.`);
  }
}

const scannerBuffer = createVertexBuffer(makeScannerCircle());
const startAngleX = 0.3;
const startAngleY = -0.55;
let angleX = startAngleX;
let angleY = startAngleY;
let zoom = 1;
let dragging = false;
let paused = false;
let lastPointerX = 0;
let lastPointerY = 0;
let crystalAngle = 0;
let ringPhase = 0;
let surgeElapsed = 3;
let doorOpen = false;
let doorAngle = 0;
let vaultAssets = null;
let lastTime = 0;

const vaultScale = 0.235;
const vaultModel = multiply(
  translation(0, -1.6 + 0.7 * vaultScale, 2.35 - 7.07 * vaultScale),
  scaling(vaultScale, vaultScale, vaultScale)
);

// Eases the faces outward, holds them apart, then brings them back together.
function crystalFaceSeparation(time) {
  if (time < 1) {
    return Math.sin(time * Math.PI / 2);
  }
  if (time < 2) {
    return 1;
  }
  return Math.sin((3 - time) * Math.PI / 2);
}

gl.enable(gl.DEPTH_TEST);
gl.enable(gl.BLEND);
gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
gl.clearColor(0.125, 0.141, 0.153, 1);

// Draws the vault using the current camera angle and animation state.
function render() {
  const pixelRatio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * pixelRatio);
  const height = Math.round(canvas.clientHeight * pixelRatio);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const aspect = canvas.width / canvas.height;
  const projection = perspective(Math.PI / 4, aspect, 0.1, 100);
  const cameraDistance = Math.max(10, 11 / aspect) / zoom;
  const view = translation(0, 0, -cameraDistance);
  const viewProjection = multiply(projection, view);
  const viewRotation = multiply(rotationY(angleY), rotationX(angleX));

  gl.useProgram(program);
  gl.uniform3f(locations.camera, 0, 0, cameraDistance);
  gl.uniform1i(locations.useMap, 0);
  const surgePulse = surgeElapsed < 3
    ? Math.sin(Math.PI * surgeElapsed / 3)
    : 0;
  const redAmount = surgePulse > 0 && Math.sin(surgeElapsed * Math.PI * 4) > 0
    ? surgePulse
    : 0;
  gl.uniform3f(
    locations.lightColor,
    1,
    1 - redAmount * 0.9,
    1 - redAmount * 0.9
  );

  if (!vaultAssets) {
    return;
  }

  const vaultWorld = multiply(viewRotation, vaultModel);
  const lightPosition = transformPoint(vaultWorld, [0, 3.75, 0]);
  gl.uniform3fv(locations.light, lightPosition);
  const ringOffset = Math.sin(ringPhase) * 1.2;
  const staticRingModel = multiply(vaultWorld, translation(0, ringOffset, 0));
  const rotatingCrystalModel = multiply(vaultWorld, rotationY(crystalAngle));

  drawObjMesh(vaultAssets.staticMesh, vaultWorld, viewProjection);
  drawCrystalFaces(
    vaultAssets.crystalMesh,
    rotatingCrystalModel,
    viewProjection,
    crystalFaceSeparation(surgeElapsed),
    1 + surgePulse * 0.5
  );

  const doorHinge = [-4.3, 4.65, 7.3275];
  // Translate to the hinge, rotate around it, then translate back.
  const doorPivot = multiply(
    translation(doorHinge[0], doorHinge[1], doorHinge[2]),
    multiply(
      rotationY(doorAngle),
      translation(-doorHinge[0], -doorHinge[1], -doorHinge[2])
    )
  );
  const doorModel = multiply(viewRotation, multiply(vaultModel, doorPivot));
  drawObjMesh(vaultAssets.doorMesh, doorModel, viewProjection);

  gl.uniform1i(locations.useMap, 0);
  const scannerRed = surgeElapsed < 3
    ? surgePulse * (0.2 + 0.8 * (Math.sin(surgeElapsed * Math.PI * 2) + 1) / 2)
    : 0;
  const scannerBlue = 1 - surgePulse;
  gl.uniform3f(
    locations.tint,
    0.12 * scannerBlue + scannerRed,
    0.85 * scannerBlue + scannerRed * 0.035,
    0.9 * scannerBlue + scannerRed * 0.035
  );
  gl.uniform1f(locations.alpha, 0.85);
  bindVertexBuffer(scannerBuffer);

  const scannerModel = multiply(
    vaultWorld,
    multiply(
      translation(0, 3.6 + ringOffset, 0),
      scaling(3.68, 1, 3.68)
    )
  );
  gl.uniformMatrix4fv(locations.model, false, scannerModel);
  gl.uniformMatrix4fv(
    locations.mvp,
    false,
    multiply(viewProjection, scannerModel)
  );
  gl.depthMask(false);
  gl.drawArrays(gl.TRIANGLES, 0, SCANNER_VERTEX_COUNT);
  gl.depthMask(true);

  drawObjMesh(vaultAssets.ringMesh, staticRingModel, viewProjection);
}

// Captures a left-button drag so it can rotate the scene.
canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) {
    return;
  }

  dragging = true;
  lastPointerX = event.clientX;
  lastPointerY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
});

// Updates the camera angles while the pointer is dragged.
canvas.addEventListener("pointermove", (event) => {
  if (!dragging) {
    return;
  }

  angleY += (event.clientX - lastPointerX) * 0.01;
  angleX = Math.max(
    -1.45,
    Math.min(1.45, angleX + (event.clientY - lastPointerY) * 0.01)
  );
  lastPointerX = event.clientX;
  lastPointerY = event.clientY;
});

// Stops dragging when the pointer is released.
canvas.addEventListener("pointerup", () => {
  dragging = false;
});

// Stops dragging if the browser cancels the pointer.
canvas.addEventListener("pointercancel", () => {
  dragging = false;
});

// Changes the zoom level with the mouse wheel.
canvas.addEventListener("wheel", (event) => {
  zoom = Math.max(0.5, Math.min(2, zoom - Math.sign(event.deltaY) * 0.08));
  event.preventDefault();
}, { passive: false });

// Restores the starting camera angle and zoom.
function resetView() {
  angleX = startAngleX;
  angleY = startAngleY;
  zoom = 1;
}

// Handles repeatable zoom keys and one-shot scene controls.
window.addEventListener("keydown", (event) => {
  if (event.key === "+") {
    zoom = Math.min(2, zoom + 0.08);
    event.preventDefault();
    return;
  } else if (event.key === "-") {
    zoom = Math.max(0.5, zoom - 0.08);
    event.preventDefault();
    return;
  }

  if (event.repeat) {
    return;
  }

  if (event.key.toLowerCase() === "r") {
    resetView();
    event.preventDefault();
  } else if (event.key.toLowerCase() === "d") {
    doorOpen = !doorOpen;
    event.preventDefault();
  } else if (event.key === "e" || event.key === "E") {
    surgeElapsed = 0;
  } else if (event.code === "Space") {
    paused = !paused;
    event.preventDefault();
  }
});
// Redraws the scene when the browser viewport changes.
window.addEventListener("resize", render);

// Advances animation by elapsed time and draws the next frame.
function animate(time) {
  const deltaTime = Math.min((time - lastTime) / 1000 || 0, 0.05);
  lastTime = time;

  if (!paused) {
    crystalAngle += deltaTime * 0.55;
    if (surgeElapsed < 3) {
      surgeElapsed += deltaTime;
      if (surgeElapsed > 3) {
        surgeElapsed = 3;
      }
    }
    const surgePulse = surgeElapsed < 3
      ? Math.sin(Math.PI * surgeElapsed / 3)
      : 0;
    ringPhase += deltaTime * (0.75 + surgePulse * 9);

    const doorTarget = doorOpen ? -1.25 : 0;
    doorAngle += (doorTarget - doorAngle) * Math.min(1, deltaTime * 5);
  }

  render();
  requestAnimationFrame(animate);
}

loadVaultAssets(gl, window.OBJ)
  .then((assets) => {
    vaultAssets = assets;
  })
  .catch((error) => {
    console.error("Unable to load the exported vault model.", error);
  });

requestAnimationFrame(animate);
