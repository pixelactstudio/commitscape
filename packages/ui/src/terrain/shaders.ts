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
uniform vec3 uDeep;
uniform vec3 uShade;
uniform vec2 uHaze;
uniform vec3 uEye;
uniform float uSea;
uniform float uLit;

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

float islandAt(vec2 c) {
  ivec2 g = cellOf(c);
  return within(g) ? texelFetch(tHeight, g, 0).g : -1.0;
}

vec4 colourAt(vec2 c) {
  ivec2 g = cellOf(c);
  return within(g) ? texelFetch(tColour, g, 0) : vec4(0.0);
}

float glowOf(vec4 c) {
  return mod(floor(floor(c.a * 255.0 + 0.5) / 4.0), 2.0) * uNight;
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
    float soft = 0.04 + 0.07 * t;
    float over = smoothstep(-soft, soft, heightAt(c) - y);
    lit = min(lit, 1.0 - over * smoothstep(0.0, 0.12 + 0.07 * t, out_ - t));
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
uniform float uChosen;
uniform float uMove;
uniform float uAway;
uniform vec2 uShift;

in vec3 position;
in vec4 aCorner;
in float aSide;
in vec4 iCell;
in vec4 iFrom;

out vec3 vWorld;
out float vEdge;
out float vNear;
out float vDrop;
out float vHaze;
flat out vec3 vNormal;
flat out float vPart;
flat out float vTop;
flat out vec4 vColour;
flat out float vPointed;

vec3 unpacked(float c) {
  return vec3(mod(floor(c / 65536.0), 256.0), mod(floor(c / 256.0), 256.0), mod(c, 256.0)) / 255.0;
}

void main() {
  vec2 centre = iCell.xy;
  float top = heightAt(centre);
  vec4 colour = colourAt(centre);
  float roll = fract(sin(iCell.z * 12.9898 + 4.1) * 43758.5453);
  if (uMove < 1.0) {
    float k = clamp(uMove * 1.4 - roll * 0.4, 0.0, 1.0);
    k = k < 0.5 ? 4.0 * k * k * k : 1.0 - pow(2.0 - 2.0 * k, 3.0) * 0.5;
    centre = mix(iFrom.xy, centre, k);
    top = mix(iFrom.z, top <= NONE + 0.5 ? -1.3 : top, k);
    if (iFrom.w >= 0.0) colour.rgb = mix(unpacked(iFrom.w), colour.rgb, k);
  }
  bool hidden = top <= NONE + 0.5;
  if (uAway > 0.0) {
    float k = clamp(uAway * 1.5 - roll * 0.5, 0.0, 1.0);
    hidden = hidden || iFrom.w < -1.5 || k >= 1.0;
    top = mix(top, -1.3, k * k * (3.0 - 2.0 * k));
  }
  vec2 side = sideOf(aSide);
  float beside = heightAt(iCell.xy + side * S3);
  float part = aCorner.z;
  bool sand = mod(floor(colour.a * 255.0 + 0.5), 4.0) > 2.5;
  float bevel = sand && beside > top - 0.01 ? 0.0 : uBevel;
  float y = top;
  vNear = 0.0;
  if (part < 0.5) {
    if (aCorner.w > 0.5) {
      float other = aCorner.x > 0.5 ? aSide + 1.0 : aSide - 1.0;
      float tall = max(beside, heightAt(iCell.xy + sideOf(other) * S3));
      vNear = clamp((tall - top) * 0.5, 0.0, 1.0) * uLit;
    }
  } else if (part < 1.5) {
    y = top - (aCorner.w > 0.5 ? bevel : 0.0);
  } else {
    bool still = uMove >= 1.0 && uAway <= 0.0 && uLit > 0.99;
    float foot = still ? max(beside - 0.02, -0.9) : -0.9;
    y = aCorner.w > 0.5 ? min(foot, top - bevel) : top - bevel;
  }
  vec3 local = vec3(centre.x + position.x, y, centre.y + position.z);
  vec3 world = vec3(local.x + uShift.x, y, local.z + uShift.y);
  vWorld = local;
  vHaze = hazeAt(world);
  vEdge = part < 0.5 ? aCorner.w : 1.0;
  vDrop = beside * uLit;
  vPart = part;
  vTop = top;
  vColour = colour;
  vPointed = abs(iCell.z - uPointed) < 0.5 ? 1.0 : abs(iCell.z - uChosen) < 0.5 ? 2.0 : 0.0;
  vNormal = part < 0.5 ? vec3(0.0, 1.0, 0.0) : part < 1.5 ? normalize(vec3(side.x, 1.1, side.y)) : vec3(side.x, 0.0, side.y);
  gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const LAND_FRAGMENT = `
${SHARED}
uniform vec3 uInk;

in vec3 vWorld;
in float vEdge;
in float vNear;
in float vDrop;
in float vHaze;
flat in vec3 vNormal;
flat in float vPart;
flat in float vTop;
flat in vec4 vColour;
flat in float vPointed;

out vec4 outColour;

void main() {
  vec3 own = vColour.rgb;
  float style = mod(floor(vColour.a * 255.0 + 0.5), 4.0);
  float glow = glowOf(vColour);
  bool beach = style > 2.5;
  float facing = dot(vNormal, uSun);
  float lit = facing <= 0.0 ? 0.0 : mix(1.0, sunlight(vWorld + vNormal * 0.02), uLit);
  float w = max(fwidth(vEdge) * 1.2, 0.015);
  vec3 col;
  if (vPart < 0.5 || (beach && vPart < 1.5)) {
    col = own * mix(uShade, vec3(1.0), max(lit, glow));
    col *= 1.0 - mix(0.30, 0.42, uNight) * vNear * smoothstep(0.2, 1.0, vEdge) * (1.0 - glow);
    if (style > 0.5 && style < 1.5) {
      float ring = smoothstep(0.70 - w, 0.70 + w, vEdge);
      col = mix(mix(uSheet, own, 0.14), col, ring);
    } else if (style > 1.5 && !beach) {
      float ring = smoothstep(0.58 - w, 0.58 + w, vEdge);
      col = mix(mix(uSheet, own, 0.34), col, ring);
    }
    float mark = vPointed > 0.5 ? smoothstep(0.72 - w, 0.72 + w, vEdge) : 0.0;
    col = mix(col, uInk, mark);
  } else if (vPart < 1.5) {
    float sunny = max(facing, 0.0) * lit;
    vec3 base = own * mix(uShade, vec3(1.0), max(lit, glow));
    vec3 catchLight = mix(vec3(1.0), min(own * 1.4 + 0.1, vec3(1.0)), uNight);
    col = mix(base * mix(0.86, 1.0, sunny), catchLight, mix(0.5, 0.3, uNight) * smoothstep(0.2, 0.9, sunny) + glow * 0.35);
    if (vPointed > 0.5) col = uInk;
  } else {
    float sunny = max(facing, 0.0) * lit;
    vec3 shaded = uShade * mix(0.8, 0.62, uNight);
    vec3 sunlit = vec3(mix(0.95, 0.74, uNight));
    col = own * mix(shaded, sunlit, smoothstep(0.0, 0.75, sunny));
    float open = max(vDrop, 0.0);
    float foot = 1.0 - exp(-max(0.0, vWorld.y - open) * 1.3);
    col *= mix(mix(0.70, 0.55, uNight), 1.0, foot);
    float spill = glow * exp(-max(0.0, vTop - vWorld.y) * 0.7);
    col = mix(col, own * 0.92, spill);
    col = max(col, own * 0.3 * glow);
    if (style > 0.5 && style < 1.5) col = mix(uSheet, own, 0.3) * mix(0.82, 1.0, sunny);
    if (vPointed > 0.5) col = mix(col, uInk, 0.35);
  }
  if (vWorld.y < 0.06) {
    float wet = 1.0 - smoothstep(-0.02, 0.06, vWorld.y);
    col *= 1.0 - 0.22 * wet;
  }
  if (vWorld.y < 0.0) {
    float under = 1.0 - exp(vWorld.y * 1.6);
    col = mix(col, uShallow, under * 0.9);
  }
  outColour = vec4(mix(col, uSheet, vHaze * 0.3), 1.0);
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
uniform sampler2D tCoastWas;
uniform vec4 uCoast;
uniform vec4 uCoastWas;
uniform float uCoastMix;
uniform float uCoastReach;
uniform float uHot;
uniform vec3 uInk;
uniform float uTime;
uniform vec3 uSpark;
uniform vec3 uContour;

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

float shore(vec2 p, out float hot) {
  vec2 c = centreOf(p);
  float near = 9.0;
  hot = 0.0;
  for (int k = 0; k < 6; k++) {
    vec2 s = sideOf(float(k));
    if (heightAt(c + s * S3) <= 0.0) continue;
    float far = APOTHEM - dot(p - c, s);
    if (far < near) {
      near = far;
      hot = abs(islandAt(c + s * S3) - uHot) < 0.5 ? 1.0 : 0.0;
    }
  }
  return near;
}

float offAt(sampler2D map, vec4 box, vec2 p) {
  vec2 st = (p - box.xy) / box.zw;
  bool inside = all(greaterThan(st, vec2(0.0))) && all(lessThan(st, vec2(1.0)));
  return inside ? texture(map, st).r * uCoastReach : uCoastReach;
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
      float glow = glowOf(own);
      float shade = mix(mix(0.62, 0.92, max(dot(-side, normalize(uSun.xz)), 0.0)), 0.55, uNight);
      float fade = 1.0 - smoothstep(0.3, 1.0, y / max(0.5, h));
      return vec4(own.rgb * mix(shade, 1.0, glow), fade * mix(1.0, 1.6, glow));
    }
    t = leave(p.xz, d, c, side);
  }
#endif
  return vec4(0.0);
}

void main() {
  vec2 p = vWorld.xz;
  vec3 view = normalize(vWorld - uEye);
  float foot = fwidth(p.x) + fwidth(p.y);
  float off = offAt(tCoast, uCoast, p);
  if (uCoastMix < 1.0) off = mix(offAt(tCoastWas, uCoastWas, p), off, uCoastMix);
  float k = clamp(off / uCoastReach, 0.0, 1.0);
  bool near = k < 0.98;

  float fine = 1.0 - smoothstep(0.10, 0.45, foot);
  float broad = 1.0 - smoothstep(0.5, 2.2, foot);
  vec2 slope = swell(p * 0.13 + vec2(uTime * 0.02, -uTime * 0.015)).yz * 0.5 * broad;
  slope += swell(p * 0.55 + vec2(-uTime * 0.05, uTime * 0.04)).yz * 0.36 * broad;
  slope += swell(mat2(0.8, -0.6, 0.6, 0.8) * p * 1.7 + vec2(uTime * 0.11, uTime * 0.07)).yz * 0.22 * fine;
  vec3 normal = normalize(vec3(-slope.x * 0.1, 1.0, -slope.y * 0.1));

  vec3 col = mix(uShallow, uDeep, smoothstep(0.02, 0.16, k));
  float alpha = mix(0.5, 1.0, smoothstep(0.0, 0.1, k));

  float lw = max(foot * 0.6, 0.025);
  float lines = 0.0;
  lines = max(lines, 1.0 - smoothstep(lw * 0.5, lw * 1.6, abs(off - 1.9)));
  lines = max(lines, 0.75 * (1.0 - smoothstep(lw * 0.5, lw * 1.6, abs(off - 4.1))));
  lines = max(lines, 0.5 * (1.0 - smoothstep(lw * 0.5, lw * 1.6, abs(off - 7.2))));
  col = mix(col, uContour, lines * mix(0.7, 0.55, uNight) * (1.0 - smoothstep(0.45, 0.8, k)) * broad);

  col += (normal.x * 0.5 - normal.z * 0.3) * mix(0.07, 0.04, uNight);

  float lit = near && uLit > 0.0 ? mix(1.0, sunlight(vec3(p.x, 0.002, p.y)), uLit) : 1.0;
  float dark = (1.0 - lit) * mix(0.2, 0.42, uNight);
  col *= 1.0 - dark;
  alpha = max(alpha, dark);

  float grazing = pow(1.0 - max(-view.y, 0.0), 3.0);
  vec3 bounce = reflect(view, normal);
  bounce.y = max(bounce.y, 0.05);
  vec4 seen = near && uLit > 0.0 ? mirrored(vec3(p.x, 0.0, p.y), bounce) : vec4(0.0);
  float gleam = clamp(seen.a * mix(mix(0.22, 0.5, grazing), mix(0.35, 0.7, grazing), uNight), 0.0, 0.9) * uLit;
  col = mix(col, seen.rgb, gleam);
  alpha = max(alpha, gleam);

  float hot;
  float coast = shore(p, hot);
  float fw = max(foot * 0.7, 0.03);
  float edge = (1.0 - smoothstep(0.06, 0.06 + fw * 1.8, coast)) * uLit;
  col = mix(col, mix(vec3(1.0), uShallow * 1.9 + 0.04, uNight), edge * mix(0.75, 0.45, uNight));
  float line = hot * uLit * (1.0 - smoothstep(0.0, foot * 0.8, coast - max(0.16, foot * 1.5)));
  float rim = (1.0 - smoothstep(0.0, 0.55, coast)) * (1.0 - edge) * uLit;
  col *= 1.0 - rim * mix(0.06, 0.12, uNight);
  alpha = max(alpha, edge);

  vec3 h = normalize(uSun - view);
  float shine = pow(max(dot(normal, h), 0.0), 520.0) * lit;
  float twinkle = smoothstep(0.6, 0.95, swell(p * 2.4 + vec2(uTime * 0.3, -uTime * 0.25)).x);
  float glint = shine * mix(0.2, 1.0, twinkle * fine) * mix(0.7, 0.5, uNight) * (1.0 - smoothstep(0.4, 1.0, k));
  col = mix(col, uSpark, clamp(glint, 0.0, 0.8));
  alpha = max(alpha, clamp(glint, 0.0, 1.0));
  col = mix(col, uInk, line);
  alpha = max(alpha, line);

  float haze = max(hazeAt(vWorld), 1.0 - uSea);
  outColour = vec4(mix(col, uSheet, haze), max(alpha, haze));
}
`;

export const FLOOR_FRAGMENT = `
${SHARED}
in vec3 vWorld;
out vec4 outColour;

void main() {
  outColour = vec4(mix(uShallow * mix(0.92, 0.8, uNight), uSheet, max(hazeAt(vWorld), 1.0 - uSea)), 1.0);
}
`;
