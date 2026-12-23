const SHARED = `
precision highp float;
precision highp int;
precision highp sampler2D;

const float S3 = 1.7320508;
const float APOTHEM = 0.8660254;
const float NONE = -9.0;

uniform sampler2D tHeight;
uniform sampler2D tColour;
uniform ivec2 uGridMin;
uniform ivec2 uGridSize;
uniform float uTallest;
uniform vec3 uSun;
uniform float uNight;
uniform vec3 uSheet;
uniform vec3 uShallow;
uniform vec3 uOpen;
uniform vec2 uHaze;
uniform vec3 uEye;

ivec2 cellOf(vec2 c) {
  int r = int(round(c.y / 1.5));
  float odd = (r & 1) == 1 ? 0.5 : 0.0;
  return ivec2(int(round(c.x / S3 - odd)), r) - uGridMin;
}

bool within(ivec2 g) {
  return g.x >= 0 && g.y >= 0 && g.x < uGridSize.x && g.y < uGridSize.y;
}

float heightAt(vec2 c) {
  ivec2 g = cellOf(c);
  return within(g) ? texelFetch(tHeight, g, 0).r : NONE;
}

vec4 colourAt(vec2 c) {
  ivec2 g = cellOf(c);
  return within(g) ? texelFetch(tColour, g, 0) : vec4(0.0);
}

vec2 centreOf(vec2 p) {
  float fr = p.y / 1.5;
  float fq = p.x / S3 - fr * 0.5;
  float fs = -fq - fr;
  float q = round(fq);
  float r = round(fr);
  float s = round(fs);
  vec3 d = abs(vec3(q - fq, r - fr, s - fs));
  if (d.x > d.y && d.x > d.z) q = -r - s;
  else if (d.y > d.z) r = -q - s;
  return vec2(S3 * (q + r * 0.5), 1.5 * r);
}

vec2 sideOf(float k) {
  float a = k * 1.0471976;
  return vec2(cos(a), sin(a));
}

float leave(vec2 p, vec2 d, vec2 c, out vec2 side) {
  vec2 o = p - c;
  vec3 dn = vec3(d.x, dot(d, vec2(0.5, APOTHEM)), dot(d, vec2(-0.5, APOTHEM)));
  vec3 on = vec3(o.x, dot(o, vec2(0.5, APOTHEM)), dot(o, vec2(-0.5, APOTHEM)));
  vec3 sg = vec3(dn.x < 0.0 ? -1.0 : 1.0, dn.y < 0.0 ? -1.0 : 1.0, dn.z < 0.0 ? -1.0 : 1.0);
  vec3 t = (sg * APOTHEM - on) / (sg * max(abs(dn), vec3(1e-5)));
  if (t.x <= t.y && t.x <= t.z) {
    side = vec2(sg.x, 0.0);
    return t.x;
  }
  if (t.y <= t.z) {
    side = vec2(0.5, APOTHEM) * sg.y;
    return t.y;
  }
  side = vec2(-0.5, APOTHEM) * sg.z;
  return t.z;
}

float sunlight(vec3 p) {
#if SUN_STEPS > 0
  float flatness = length(uSun.xz);
  vec2 d = uSun.xz / flatness;
  float climb = uSun.y / flatness;
  vec2 c = centreOf(p.xz);
  vec2 side;
  float lit = 1.0;
  float t = leave(p.xz, d, c, side);
  for (int i = 0; i < SUN_STEPS; i++) {
    float y = p.y + climb * t;
    if (y > uTallest) break;
    c += side * S3;
    float out_ = leave(p.xz, d, c, side);
    float soft = 0.05 + 0.09 * t;
    float over = smoothstep(-soft, soft, heightAt(c) - y);
    lit = min(lit, 1.0 - over * smoothstep(0.0, 0.16 + 0.08 * t, out_ - t));
    t = out_;
  }
  return lit;
#else
  return 1.0;
#endif
}

float hazeAt(vec3 p) {
  return smoothstep(uHaze.x, uHaze.y, distance(p, uEye));
}
`;

export const LAND_VERTEX = `
${SHARED}
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform float uBevel;
uniform float uPointed;

in vec3 position;
in vec4 aCorner;
in float aSide;
in vec4 iCell;

out vec3 vWorld;
out float vEdge;
out float vNear;
out float vDrop;
flat out vec3 vNormal;
flat out float vPart;
flat out float vTop;
flat out vec4 vColour;
flat out float vBorder;
flat out float vPointed;

void main() {
  vec2 centre = iCell.xy;
  float top = heightAt(centre);
  vec4 colour = colourAt(centre);
  vec2 side = sideOf(aSide);
  float beside = heightAt(centre + side * S3);
  float part = aCorner.z;
  float y = top;
  vNear = 0.0;
  if (part < 0.5) {
    if (aCorner.w > 0.5) {
      float other = aCorner.x > 0.5 ? aSide + 1.0 : aSide - 1.0;
      float tall = max(beside, heightAt(centre + sideOf(other) * S3));
      vNear = clamp((tall - top) * 0.55, 0.0, 1.0);
    }
  } else if (part < 1.5) {
    y = top - (aCorner.w > 0.5 ? uBevel : 0.0);
  } else {
    float foot = max(beside - 0.02, top < 0.0 ? top - 0.4 : -0.9);
    y = aCorner.w > 0.5 ? min(foot, top - uBevel) : top - uBevel;
  }
  vec3 world = vec3(centre.x + position.x, y, centre.y + position.z);
  vWorld = world;
  vEdge = part < 0.5 ? aCorner.w : 1.0;
  vDrop = beside;
  vPart = part;
  vTop = top;
  vColour = colour;
  vBorder = mod(floor(iCell.w / pow(2.0, aSide) + 0.001), 2.0);
  vPointed = abs(iCell.z - uPointed) < 0.5 ? 1.0 : 0.0;
  vNormal = part < 0.5 ? vec3(0.0, 1.0, 0.0) : part < 1.5 ? normalize(vec3(side.x, 1.0, side.y)) : vec3(side.x, 0.0, side.y);
  gl_Position = top <= NONE + 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const LAND_FRAGMENT = `
${SHARED}
uniform vec3 uInk;
uniform float uTime;
uniform float uRegions;

in vec3 vWorld;
in float vEdge;
in float vNear;
in float vDrop;
flat in vec3 vNormal;
flat in float vPart;
flat in float vTop;
flat in vec4 vColour;
flat in float vBorder;
flat in float vPointed;

out vec4 outColour;

void main() {
  vec3 own = vColour.rgb;
  float style = floor(vColour.a * 255.0 + 0.5);
  bool sunk = vTop < 0.0;
  float fine = 1.0 - smoothstep(0.12, 0.5, fwidth(vWorld.x) + fwidth(vWorld.z));
  float facing = max(dot(vNormal, uSun), 0.0);
  float lit = sunk || (vPart > 1.5 && facing <= 0.0) ? 1.0 : sunlight(vWorld + vNormal * 0.015);
  vec3 cool = mix(vec3(0.70, 0.78, 0.80), vec3(0.50, 0.58, 0.64), uNight);
  vec3 col;
  if (vPart < 0.5) {
    col = own * mix(cool, vec3(1.0), lit);
    col *= 1.0 - 0.30 * vNear * smoothstep(0.1, 1.0, vEdge);
    float w = max(fwidth(vEdge) * 1.2, 0.02);
    if (style > 0.5 && style < 1.5) {
      float ring = smoothstep(0.72 - w, 0.72 + w, vEdge);
      col = mix(mix(uSheet, own, 0.16), own, ring);
    } else if (style > 1.5) {
      float ring = smoothstep(0.62 - w, 0.62 + w, vEdge);
      col = mix(mix(uSheet, own, 0.30), col, ring);
    }
    float seam = vBorder * uRegions * smoothstep(0.90 - w, 0.90 + w, vEdge);
    col = mix(col, uInk, 0.34 * seam);
    col = mix(col, uInk, vPointed * smoothstep(0.80 - w, 0.80 + w, vEdge));
  } else if (vPart < 1.5) {
    float catchLight = mix(0.10, 0.42, smoothstep(0.55, 0.98, facing)) * mix(0.35, 1.0, lit);
    vec3 glow = mix(vec3(1.0), min(own * 1.7 + 0.05, vec3(1.0)), uNight);
    col = mix(own * mix(cool, vec3(1.0), lit), glow, catchLight);
    col = mix(col, uInk, 0.34 * vBorder * uRegions);
    col = mix(col, uInk, vPointed);
  } else {
    float sunny = facing * lit;
    float shade = mix(mix(0.66, 0.93, sunny), mix(0.42, 0.80, sunny), uNight);
    float open = max(vDrop, 0.0);
    float foot = 1.0 - exp(-max(0.0, vWorld.y - open) * 1.1);
    shade *= mix(0.80, 1.0, foot);
    col = own * mix(mix(cool, vec3(1.0), 0.6), vec3(1.0), shade) * shade;
    if (style > 0.5 && style < 1.5) col = mix(uSheet, own, 0.35) * shade;
  }
  if (vWorld.y < 0.0) {
    float under = 1.0 - exp(vWorld.y * 1.5);
    float ripple = sin(vWorld.x * 2.1 + uTime * 0.5 + sin(vWorld.z * 1.7 - uTime * 0.35)) * sin(vWorld.z * 2.4 - uTime * 0.4 + sin(vWorld.x * 1.3));
    col += (1.0 - uNight * 0.7) * 0.035 * smoothstep(0.45, 1.0, ripple) * fine;
    col = mix(col, uShallow, under);
  }
  outColour = vec4(mix(col, uSheet, hazeAt(vWorld)), 1.0);
}
`;

export const WATER_VERTEX = `
${SHARED}
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform vec4 uReach;
in vec3 position;
out vec3 vWorld;

void main() {
  vWorld = vec3(uReach.x + position.x * uReach.z, LEVEL, uReach.y + position.z * uReach.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const WATER_FRAGMENT = `
${SHARED}
uniform sampler2D tCoast;
uniform vec4 uCoast;
uniform float uCoastReach;
uniform float uTime;
uniform vec3 uSpark;

in vec3 vWorld;
out vec4 outColour;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 swell(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b, c) - a + k * u.yx));
}

float shore(vec2 p, out float beside) {
  vec2 c = centreOf(p);
  float near = 9.0;
  beside = 0.0;
  for (int k = 0; k < 6; k++) {
    vec2 s = sideOf(float(k));
    if (heightAt(c + s * S3) > 0.0) near = min(near, APOTHEM - dot(p - c, s));
  }
  return near;
}

vec4 mirrored(vec3 p, vec3 look) {
#if MIRROR_STEPS > 0
  vec2 d = normalize(look.xz);
  float climb = look.y / max(1e-3, length(look.xz));
  vec2 c = centreOf(p.xz);
  vec2 side;
  float t = leave(p.xz, d, c, side);
  for (int i = 0; i < MIRROR_STEPS; i++) {
    float y = climb * t;
    if (y > uTallest) break;
    c += side * S3;
    float h = heightAt(c);
    if (h > y) {
      vec4 own = colourAt(c);
      float shade = mix(mix(0.70, 0.95, max(dot(-side, uSun.xz), 0.0)), 0.75, uNight);
      return vec4(own.rgb * shade, 1.0 - smoothstep(0.35, 1.0, y / max(0.5, uTallest)));
    }
    t = leave(p.xz, d, c, side);
  }
#endif
  return vec4(0.0);
}

void main() {
  vec2 p = vWorld.xz;
  vec3 view = normalize(vWorld - uEye);
  float away = distance(vWorld, uEye);
  float foot = fwidth(p.x) + fwidth(p.y);
  vec2 st = (p - uCoast.xy) / uCoast.zw;
  float off = all(greaterThan(st, vec2(0.0))) && all(lessThan(st, vec2(1.0))) ? texture(tCoast, st).r * uCoastReach : uCoastReach;

  float fine = 1.0 - smoothstep(0.10, 0.45, foot);
  float broad = 1.0 - smoothstep(0.5, 2.2, foot);
  vec2 slope = swell(p * 0.16 + vec2(uTime * 0.035, -uTime * 0.025)).yz * 0.5 * broad;
  slope += swell(p * 0.62 + vec2(-uTime * 0.09, uTime * 0.07)).yz * 0.42 * broad;
  slope += swell(mat2(0.8, -0.6, 0.6, 0.8) * p * 1.9 + vec2(uTime * 0.21, uTime * 0.13)).yz * 0.26 * fine;
  vec3 normal = normalize(vec3(-slope.x * 0.16, 1.0, -slope.y * 0.16));

  float deep = smoothstep(0.0, 1.0, off / uCoastReach);
  vec3 col = mix(uShallow, uOpen, pow(deep, 0.6));
  float alpha = mix(0.42, 1.0, smoothstep(0.0, 0.22, deep));
  col += (normal.x * 0.55 - normal.z * 0.35) * mix(0.16, 0.10, uNight);

  float lit = off < uCoastReach * 0.98 ? sunlight(vec3(p.x, 0.002, p.y)) : 1.0;
  float dark = (1.0 - lit) * mix(0.17, 0.42, uNight);
  col *= 1.0 - dark;
  alpha = max(alpha, dark);

  float grazing = pow(1.0 - max(-view.y, 0.0), 3.0);
  vec3 bounce = reflect(view, normal);
  bounce.y = max(bounce.y, 0.05);
  vec4 seen = off < uCoastReach * 0.98 ? mirrored(vec3(p.x, 0.0, p.y), bounce) : vec4(0.0);
  float gleam = seen.a * mix(0.30, 0.62, grazing);
  col = mix(col, seen.rgb, gleam);
  alpha = max(alpha, gleam);
  col = mix(col, uSheet, grazing * 0.30 * (1.0 - gleam) * (1.0 - uNight));

  float beside;
  float near = shore(p, beside);
  float w = max(foot * 0.7, 0.03);
  float breath = 0.05 * sin(uTime * 0.6 + p.x * 0.35 + p.y * 0.27);
  float line = 1.0 - smoothstep(0.10, 0.10 + w * 1.6, near);
  float second = 1.0 - smoothstep(w * 0.6, w * 1.8, abs(near - 0.48 - breath));
  float foam = max(line * mix(0.8, 0.4, uNight), second * mix(0.3, 0.12, uNight) * fine);
  col = mix(col, mix(vec3(1.0), uShallow * 2.4, uNight), foam);
  alpha = max(alpha, foam);

  vec3 h = normalize(uSun - view);
  float shine = pow(max(dot(normal, h), 0.0), 420.0) * lit;
  float twinkle = smoothstep(0.55, 0.95, swell(p * 2.6 + vec2(uTime * 0.5, -uTime * 0.4)).x);
  float glint = shine * mix(0.25, 1.2, twinkle * fine) * mix(0.8, 0.55, uNight);
  col = mix(col, uSpark, clamp(glint, 0.0, 0.85));
  alpha = max(alpha, clamp(glint, 0.0, 1.0));

  float haze = hazeAt(vWorld);
  outColour = vec4(mix(col, uSheet, haze), max(alpha, haze));
}
`;

export const FLOOR_FRAGMENT = `
${SHARED}
in vec3 vWorld;
out vec4 outColour;

void main() {
  outColour = vec4(mix(uShallow, uSheet, hazeAt(vWorld)), 1.0);
}
`;
