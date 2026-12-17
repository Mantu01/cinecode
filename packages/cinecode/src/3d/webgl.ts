import type { Canvas } from "@napi-rs/canvas";
import { createError, ErrorCode } from "../errors/index.js";
import type { GLTFAPI } from "./gltf-parser.js";
import { getAccessorData } from "./gltf-parser.js";
import { sampleEnvMap } from "./env-lighting.js";
import { resolveMaterialOverrides } from "./materials.js";
import { computeVertexColors, resolveLight } from "./pbr.js";
import { DEFAULT_MATERIAL, type PBRMaterial } from "./materials.js";
import { applySkinning } from "./skeleton.js";
import { computeSkinMatrices, identityMat4, mat4FromTrs, multiplyMat4 } from "./skinning.js";
import type { Mat4, SkeletonState, SkinBinding } from "./skeleton.js";
import {
  fovRadians,
  lookAtMatrix4,
  parseHexColor,
  perspectiveMatrix4,
  resolveCameraEye,
} from "./camera-math.js";
import type { Model3dOptions } from "./renderer.js";

export function tryAcquireWebGl2(width: number, height: number, canvas: Canvas): GlContext | null {
  try {
    const OffscreenCtor = (globalThis as { OffscreenCanvas?: new (w: number, h: number) => { getContext: (id: string) => unknown } }).OffscreenCanvas;
    if (OffscreenCtor) {
      const ctx = new OffscreenCtor(width, height).getContext("webgl2");
      if (ctx) return ctx as GlContext;
    }
  // Note: handled: OffscreenCanvas absent in headless Node runtimes
  } catch {
    // Fallback below
  }
  try {
    return (canvas.getContext("webgl2" as never) as unknown as GlContext) ?? null;
  // Note: handled: @napi-rs/canvas throws/returns null for unsupported context IDs
  } catch {
    return null;
  }
}

export class WebGl2Backend {
  private gl: GlContext | null = null;
  private program: object | null = null;
  private vertexBuffer: object | null = null;
  private colorBuffer: object | null = null;
  private indexBuffer: object | null = null;

  render(
    gl: GlContext,
    canvas: Canvas,
    api: GLTFAPI,
    frame: number,
    fps: number,
    skeleton: SkeletonState | null,
    skinBindings: readonly SkinBinding[],
    selectedClip: string | null,
    options: Model3dOptions,
  ): Canvas {
    this.gl = gl;
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const time = fps > 0 ? frame / fps : 0;
    const projection = options.projectionMatrix
      ? new Float32Array(options.projectionMatrix)
      : perspectiveMatrix4(fovRadians(options.camera?.fov), options.width / options.height, options.camera?.near ?? 0.1, options.camera?.far ?? 1000);
    const { eye, target, up } = resolveCameraEye(time, options.camera, options.animation);
    const view = options.viewMatrix ? new Float32Array(options.viewMatrix) : lookAtMatrix4(eye, target, up);

    const scene = api.scenes[api.scene] ?? api.scenes[0];
    if (scene) {
      for (const nodeIdx of scene.nodes) {
        this.renderNode(gl, api, nodeIdx, projection, view, frame, fps, skeleton, skinBindings, selectedClip, options);
      }
    }
    this.readback(gl, canvas, options.width, options.height);
    return canvas;
  }

  private renderNode(
    gl: GlContext,
    api: GLTFAPI,
    nodeIdx: number,
    projection: Mat4,
    view: Mat4,
    frame: number,
    fps: number,
    skeleton: SkeletonState | null,
    skinBindings: readonly SkinBinding[],
    selectedClip: string | null,
    options: Model3dOptions,
    parent?: Mat4,
  ): void {
    const node = api.nodes[nodeIdx];
    if (!node) return;
    const local = node.matrix
      ? new Float32Array(node.matrix)
      : mat4FromTrs(
          (node.translation ?? [0, 0, 0]) as [number, number, number],
          (node.rotation ?? [0, 0, 0, 1]) as [number, number, number, number],
          (node.scale ?? [1, 1, 1]) as [number, number, number],
        );
    const world = parent ? multiplyMat4(parent, local) : local;

    if (node.mesh !== undefined) {
      const mesh = api.meshes[node.mesh];
      if (mesh) {
        const mvp = multiplyMat4(projection, multiplyMat4(view, world));
        const skinMats = node.skin !== undefined ? this.resolveSkin(node.skin, frame, fps, skeleton, skinBindings, selectedClip, options) : null;
        for (const prim of mesh.primitives) {
          const posIdx = prim.attributes.POSITION;
          if (posIdx === undefined) continue;
          let positions = getAccessorData(api, posIdx) as Float32Array;
          let normals = prim.attributes.NORMAL !== undefined ? (getAccessorData(api, prim.attributes.NORMAL) as Float32Array) : undefined;
          if (skinMats && prim.attributes.JOINTS_0 !== undefined && prim.attributes.WEIGHTS_0 !== undefined) {
            const joints = Float32Array.from(getAccessorData(api, prim.attributes.JOINTS_0) as unknown as ArrayLike<number>);
            const rawW = getAccessorData(api, prim.attributes.WEIGHTS_0);
            const weights = rawW instanceof Uint8Array || rawW instanceof Uint16Array
              ? Float32Array.from(rawW as unknown as ArrayLike<number>, (v) => v / 255)
              : Float32Array.from(rawW as unknown as ArrayLike<number>);
            const skinned = applySkinning(positions, normals, joints, weights, skinMats, null);
            positions = skinned.vertices;
            normals = skinned.normals;
          }
          const idxData = prim.indices !== undefined ? getAccessorData(api, prim.indices) : null;
          const indices = idxData
            ? (idxData instanceof Uint32Array ? idxData : new Uint16Array(idxData as unknown as ArrayLike<number>))
            : null;
          const mat = this.resolveMat(api, prim.material, options);
          const envColor = options.environment ? sampleEnvMap(options.environment, [0, 0, 1]) : undefined;
          const dir = options.lighting?.directional;
          const light = resolveLight(
            dir?.direction && dir.direction.length >= 3 ? [dir.direction[0]!, dir.direction[1]!, dir.direction[2]!] : [0.4, -1, 0.6],
            parseHexColor(dir?.color ?? "#ffffff"),
            dir?.intensity ?? 1,
          );
          const colors = computeVertexColors(normals, Math.floor(positions.length / 3), {
            material: mat,
            light,
            environment: { ambientColor: envColor ?? [1, 1, 1], ambientIntensity: envColor ? 1 : 0.1, specularBoost: envColor ? 1 : 0 },
            viewDirection: [0, 0, 1],
          });
          this.draw(gl, positions, indices, mvp, colors);
        }
      }
    }
    for (const c of node.children ?? []) {
      this.renderNode(gl, api, c, projection, view, frame, fps, skeleton, skinBindings, selectedClip, options, world);
    }
  }

  private resolveSkin(
    skinIdx: number,
    frame: number,
    fps: number,
    skeleton: SkeletonState | null,
    bindings: readonly SkinBinding[],
    clipName: string | null,
    options: Model3dOptions,
  ): readonly Mat4[] | null {
    const binding = bindings[skinIdx];
    if (!skeleton || !binding) return null;
    const clip = skeleton.animClips.find((c) => c.name === clipName);
    const mats = computeSkinMatrices(skeleton, { clip, time: frame / Math.max(1, fps), speed: options.skeletal?.speed ?? 1, loop: options.skeletal?.loop ?? true });
    return binding.joints.map((j) => mats.get(j) ?? identityMat4());
  }

  private resolveMat(api: GLTFAPI, idx: number | undefined, options: Model3dOptions): PBRMaterial {
    if (idx === undefined || !api.materials[idx]) return resolveMaterialOverrides(DEFAULT_MATERIAL, idx, options.materialOverrides);
    const def = api.materials[idx]!;
    const pbr = def.pbrMetallicRoughness;
    const bc = pbr?.baseColorFactor;
    const em = def.emissiveFactor;
    return resolveMaterialOverrides({
      name: def.name,
      baseColorFactor: bc && bc.length >= 4 ? [bc[0]!, bc[1]!, bc[2]!, bc[3]!] : DEFAULT_MATERIAL.baseColorFactor,
      metallicFactor: pbr?.metallicFactor ?? DEFAULT_MATERIAL.metallicFactor,
      roughnessFactor: pbr?.roughnessFactor ?? DEFAULT_MATERIAL.roughnessFactor,
      emissiveFactor: em && em.length >= 3 ? [em[0]!, em[1]!, em[2]!] : [0, 0, 0],
      normalScale: 1,
      doubleSided: def.doubleSided ?? false,
    }, idx, options.materialOverrides);
  }

  private draw(gl: GlContext, pos: Float32Array, idx: Uint16Array | Uint32Array | null, mvp: Mat4, colors: Uint8Array): void {
    if (!this.program) {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, "attribute vec3 aPosition;attribute vec4 aColor;uniform mat4 uMVP;varying vec4 vColor;void main(){vColor=aColor;gl_Position=uMVP*vec4(aPosition,1.0);}");
      gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, "precision mediump float;varying vec4 vColor;void main(){gl_FragColor=vColor;}");
      gl.compileShader(fs);
      this.program = gl.createProgram();
      gl.attachShader(this.program, vs);
      gl.attachShader(this.program, fs);
      gl.linkProgram(this.program);
    }
    gl.useProgram(this.program);
    this.vertexBuffer ??= gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    const pLoc = gl.getAttribLocation(this.program, "aPosition");
    gl.enableVertexAttribArray(pLoc);
    gl.vertexAttribPointer(pLoc, 3, gl.FLOAT, false, 0, 0);

    this.colorBuffer ??= gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
    const cLoc = gl.getAttribLocation(this.program, "aColor");
    if (cLoc >= 0) { gl.enableVertexAttribArray(cLoc); gl.vertexAttribPointer(cLoc, 4, gl.UNSIGNED_BYTE, true, 0, 0); }

    const mvpLoc = gl.getUniformLocation(this.program, "uMVP");
    if (mvpLoc) gl.uniformMatrix4fv(mvpLoc, false, mvp as never);

    if (idx) {
      this.indexBuffer ??= gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.drawElements(gl.TRIANGLES, idx.length, idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
    } else {
      gl.drawArrays(gl.TRIANGLES, 0, pos.length / 3);
    }
  }

  private readback(gl: GlContext, canvas: Canvas, w: number, h: number): void {
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const flipped = new Uint8ClampedArray(w * h * 4);
    for (let r = 0; r < h; r += 1) flipped.set(pixels.subarray((h - 1 - r) * w * 4, (h - r) * w * 4), r * w * 4);
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(w, h);
    img.data.set(flipped);
    ctx.putImageData(img, 0, 0);
  }

  dispose(): void {
    if (this.gl) {
      for (const b of [this.vertexBuffer, this.colorBuffer, this.indexBuffer]) if (b) this.gl.deleteBuffer(b);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.gl = null;
    this.program = null;
    this.vertexBuffer = null;
    this.colorBuffer = null;
    this.indexBuffer = null;
  }
}

export function requireWebGl2Error(): never {
  throw createError(ErrorCode.CC4001, {
    frame: 0,
    source: "webgl2",
    reason: "WebGL2 backend explicitly requested but no WebGL2 context is available in this runtime.",
  });
}

export interface GlContext {
  readonly ARRAY_BUFFER: number;
  readonly BACK: number;
  readonly COLOR_BUFFER_BIT: number;
  readonly CULL_FACE: number;
  readonly DEPTH_BUFFER_BIT: number;
  readonly DEPTH_TEST: number;
  readonly ELEMENT_ARRAY_BUFFER: number;
  readonly FLOAT: number;
  readonly FRAGMENT_SHADER: number;
  readonly RGBA: number;
  readonly STATIC_DRAW: number;
  readonly TRIANGLES: number;
  readonly UNSIGNED_BYTE: number;
  readonly UNSIGNED_INT: number;
  readonly UNSIGNED_SHORT: number;
  readonly VERTEX_SHADER: number;
  attachShader(program: object | null, shader: object | null): void;
  bindBuffer(target: number, buffer: object | null): void;
  bufferData(target: number, data: ArrayBufferView | null, usage: number): void;
  clear(mask: number): void;
  clearColor(red: number, green: number, blue: number, alpha: number): void;
  compileShader(shader: object | null): void;
  createBuffer(): object | null;
  createProgram(): object | null;
  createShader(type: number): object | null;
  cullFace(mode: number): void;
  deleteBuffer(buffer: object | null): void;
  deleteProgram(program: object | null): void;
  drawArrays(mode: number, first: number, count: number): void;
  drawElements(mode: number, count: number, type: number, offset: number): void;
  enable(cap: number): void;
  enableVertexAttribArray(index: number): void;
  getAttribLocation(program: object | null, name: string): number;
  getUniformLocation(program: object | null, name: string): object | null;
  linkProgram(program: object | null): void;
  readPixels(x: number, y: number, w: number, h: number, format: number, type: number, pixels: ArrayBufferView | null): void;
  shaderSource(shader: object | null, source: string): void;
  uniformMatrix4fv(location: object | null, transpose: boolean, value: Float32Array): void;
  useProgram(program: object | null): void;
  vertexAttribPointer(index: number, size: number, type: number, normalized: boolean, stride: number, offset: number): void;
}
