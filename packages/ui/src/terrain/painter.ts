import { EMPTY } from "./grid";
import type { Rgb } from "./look";
import { prism } from "./prism";
import {
  FLOOR_FRAGMENT,
  LAND_FRAGMENT,
  LAND_VERTEX,
  WATER_FRAGMENT,
  WATER_VERTEX,
} from "./shaders";

export type Values = Readonly<Record<string, number | ArrayLike<number>>>;

/** What a land gives the painter to keep, each under a number no other has: its columns, the tables of their heights and colours, and how far the water lies from a coast. */
export type Order =
  | { kind: "columns"; id: number; cells: Float32Array; from: Float32Array }
  | { kind: "from"; id: number; from: Float32Array }
  | {
      kind: "tables";
      id: number;
      cols: number;
      rows: number;
      heights: Float32Array;
      colours: Uint8Array;
    }
  | { kind: "coast"; id: number; cols: number; rows: number; far: Uint8Array }
  | { kind: "drop"; ids: readonly number[] };

/** One picture of a land: its size in pixels, how far shadows and mirror images are followed, and what its columns and its water are drawn with. */
export type Picture = {
  width: number;
  height: number;
  sun: number;
  mirror: number;
  clear: Rgb;
  shared: Values;
  fields: readonly { id: number; values: Values }[];
  sea: { values: Values; field: number | null; coast: number | null; was: number | null };
};

type Canvas = HTMLCanvasElement | OffscreenCanvas;

type Uniform = { name: string; at: WebGLUniformLocation; type: number; unit: number };

type Program = { program: WebGLProgram; uniforms: Uniform[] };

type Columns = {
  shape: WebGLVertexArrayObject;
  count: number;
  from: WebGLBuffer;
  own: WebGLBuffer;
};

type Kind = "land" | "water" | "floor";

const SOURCES: Record<Kind, readonly [vertex: string, fragment: string, more: string]> = {
  land: [LAND_VERTEX, LAND_FRAGMENT, ""],
  water: [WATER_VERTEX, WATER_FRAGMENT, "#define LEVEL 0.0\n"],
  floor: [WATER_VERTEX, FLOOR_FRAGMENT, "#define LEVEL -1.4\n"],
};

const ATTRIBUTES = ["position", "aCorner", "aSide", "iCell", "iFrom"] as const;

const PLANE = new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]);

/** Draws lands with WebGL on one canvas, in a worker or on the page. */
export class Painter {
  readonly canvas: Canvas;
  /** Whether the processor does the work of a graphics card here. */
  readonly soft: boolean;
  private readonly gl: WebGL2RenderingContext;
  private readonly programs = new Map<string, Program>();
  private readonly columns = new Map<number, Columns>();
  private readonly textures = new Map<string, WebGLTexture>();
  private readonly prism = prism(true);
  private readonly shape: readonly WebGLBuffer[];
  private readonly plane: WebGLVertexArrayObject;

  constructor(canvas: Canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      stencil: false,
      powerPreference: "high-performance",
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("This browser cannot draw in three dimensions.");
    this.gl = gl;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    this.soft = /swiftshader|llvmpipe|software/i.test(String(name));
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.shape = [this.prism.position, this.prism.corner, this.prism.side].map((d) =>
      this.buffer(d),
    );
    this.plane = gl.createVertexArray();
    gl.bindVertexArray(this.plane);
    this.point(0, this.buffer(PLANE), 3, 0);
    this.table("height none", 1, 1, new Float32Array([EMPTY, -1]));
    this.picture("none", 1, 1, new Uint8Array([255]));
  }

  private buffer(data: Float32Array): WebGLBuffer {
    const { gl } = this;
    const made = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, made);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return made;
  }

  private point(at: number, buffer: WebGLBuffer, size: number, each: number): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(at, each);
  }

  private texture(name: string, filter: number): void {
    const { gl } = this;
    const had = this.textures.get(name);
    if (had) return gl.bindTexture(gl.TEXTURE_2D, had);
    const made = gl.createTexture();
    this.textures.set(name, made);
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private table(name: string, cols: number, rows: number, data: Float32Array): void {
    const { gl } = this;
    this.texture(name, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, cols, rows, 0, gl.RG, gl.FLOAT, data);
  }

  private picture(name: string, cols: number, rows: number, data: Uint8Array): void {
    const { gl } = this;
    this.texture(name, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cols, rows, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  take(order: Order): void {
    const { gl } = this;
    if (order.kind === "columns") {
      const shape = gl.createVertexArray();
      const own = this.buffer(order.cells);
      const from = this.buffer(order.from);
      gl.bindVertexArray(shape);
      for (const [at, size] of [3, 4, 1].entries()) this.point(at, this.shape[at]!, size, 0);
      this.point(3, own, 4, 1);
      this.point(4, from, 4, 1);
      this.columns.set(order.id, { shape, count: order.cells.length / 4, own, from });
    } else if (order.kind === "from") {
      const had = this.columns.get(order.id);
      if (!had) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, had.from);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, order.from);
    } else if (order.kind === "tables") {
      const { id, cols, rows } = order;
      this.table(`height ${id}`, cols, rows, order.heights);
      this.texture(`colour ${id}`, gl.NEAREST);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        cols,
        rows,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        order.colours,
      );
    } else if (order.kind === "coast")
      this.picture(`coast ${order.id}`, order.cols, order.rows, order.far);
    else for (const id of order.ids) this.drop(id);
  }

  private drop(id: number): void {
    const { gl } = this;
    const had = this.columns.get(id);
    if (had) {
      gl.deleteVertexArray(had.shape);
      gl.deleteBuffer(had.own);
      gl.deleteBuffer(had.from);
      this.columns.delete(id);
    }
    for (const name of [`height ${id}`, `colour ${id}`, `coast ${id}`]) {
      const texture = this.textures.get(name);
      if (texture) gl.deleteTexture(texture);
      this.textures.delete(name);
    }
  }

  private program(kind: Kind, sun: number, mirror: number): Program {
    const key = `${kind} ${sun} ${mirror}`;
    const had = this.programs.get(key);
    if (had) return had;
    const { gl } = this;
    const [vertex, fragment, more] = SOURCES[kind];
    const head = `#version 300 es\n${more}#define SUN_STEPS ${sun}\n#define MIRROR_STEPS ${mirror}\n`;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, head + source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    for (const [at, name] of ATTRIBUTES.entries()) gl.bindAttribLocation(program, at, name);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "A shader did not compile.");
    const uniforms: Uniform[] = [];
    let unit = 0;
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const { name, type } = gl.getActiveUniform(program, i)!;
      const at = gl.getUniformLocation(program, name);
      if (at) uniforms.push({ name, at, type, unit: type === gl.SAMPLER_2D ? unit++ : -1 });
    }
    const made = { program, uniforms };
    this.programs.set(key, made);
    return made;
  }

  private use(kind: Kind, p: Picture, own: Values, images: Record<string, string>): void {
    const { gl } = this;
    const { program, uniforms } = this.program(kind, p.sun, p.mirror);
    gl.useProgram(program);
    for (const { name, at, type, unit } of uniforms) {
      if (unit >= 0) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(
          gl.TEXTURE_2D,
          this.textures.get(images[name] ?? "none") ?? this.textures.get("none")!,
        );
        gl.uniform1i(at, unit);
        continue;
      }
      const value = own[name] ?? p.shared[name];
      if (value === undefined) continue;
      if (typeof value === "number") gl.uniform1f(at, value);
      else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(at, false, Float32Array.from(value));
      else if (type === gl.INT_VEC2) gl.uniform2i(at, value[0]!, value[1]!);
      else if (type === gl.FLOAT_VEC2) gl.uniform2f(at, value[0]!, value[1]!);
      else if (type === gl.FLOAT_VEC3) gl.uniform3f(at, value[0]!, value[1]!, value[2]!);
      else gl.uniform4f(at, value[0]!, value[1]!, value[2]!, value[3]!);
    }
  }

  draw(p: Picture): void {
    const { gl, canvas } = this;
    if (canvas.width !== p.width) canvas.width = p.width;
    if (canvas.height !== p.height) canvas.height = p.height;
    gl.viewport(0, 0, p.width, p.height);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clearColor(...p.clear, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const { id, values } of p.fields) {
      const field = this.columns.get(id);
      if (!field) continue;
      this.use("land", p, values, { tHeight: `height ${id}`, tColour: `colour ${id}` });
      gl.bindVertexArray(field.shape);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.prism.count, field.count);
    }
    const { field, coast, was, values } = p.sea;
    const images = {
      tHeight: field === null ? "height none" : `height ${field}`,
      tColour: field === null ? "none" : `colour ${field}`,
      tCoast: coast === null ? "none" : `coast ${coast}`,
      tCoastWas: was === null ? "none" : `coast ${was}`,
    };
    gl.bindVertexArray(this.plane);
    this.use("floor", p, values, images);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    this.use("water", p, values, images);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
