// Satellite 배경: 지구 (satellite.js 에서 나눔)

// --- 지구 (2026-12-01 다시 만듦. 자료는 textures/satellite/SOURCES.txt) -----------------------------------
// 낮: NASA Blue Marble Next Generation (2004년 7월, 지형·해저 음영) / 밤: NASA Black Marble 2016 의 도시 불빛.
// 구름은 사진 없이 셰이더로 그린다 (적도와 중위도에 많고 아열대에 적게, 흐름을 따라 말린 모양). 대기는 가장자리의 푸른 띠와
// 낮밤 경계의 노을빛, 그리고 지구 밖으로 살짝 번지는 얇은 껍질(AIR_FS). 바다에는 해가 비친다
export const EARTH_VS = 'varying vec3 vN, vV, vO; varying vec2 vUv; void main(){ vUv = uv; vO = position; vec4 mv = modelViewMatrix * vec4(position, 1.); vV = -mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }';
export const EARTH_FS = /* glsl */`
varying vec3 vN, vV, vO; varying vec2 vUv;
uniform sampler2D tMap, tNight; uniform vec3 uSun; uniform float uReady, uNight, uT;
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1., 0., 0.)), f.x), mix(h31(i + vec3(0., 1., 0.)), h31(i + vec3(1., 1., 0.)), f.x), f.y),
             mix(mix(h31(i + vec3(0., 0., 1.)), h31(i + vec3(1., 0., 1.)), f.x), mix(h31(i + vec3(0., 1., 1.)), h31(i + vec3(1., 1., 1.)), f.x), f.y), f.z); }
float fbmA(vec3 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++) { s += a * vn3(p); p = p * 2.03 + 7.3; a *= .5; } return s / .875; }
float fbmB(vec3 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vn3(p); p = p * 2.03 + 7.3; a *= .5; } return s / .96875; }
// 구름 덮임 (0~1). d: 지구에 붙은 좌표의 방향 (y 가 북쪽)
float cloudAt(vec3 d){
  float lat = asin(clamp(d.y, -1., 1.));
  vec3 q = d * 2.7;
  vec3 w = vec3(fbmA(q * 1.3 + 2.1), fbmA(q * 1.3 + 9.4), fbmA(q * 1.3 + 17.7)) - .5;   // 큰 흐름: 구름 띠가 소용돌이처럼 말린다
  float c = fbmB(q * 2.1 + w * 1.7) * .8 + fbmA(q * 8.5 + w * 3.4) * .2;
  float belt = .085 * cos(lat * 6.) + .05 * exp(-lat * lat * 30.) - .07 * exp(-pow((abs(lat) - .42) / .16, 2.));   // 적도·중위도에 많고 아열대(사막 위)에 적다
  return smoothstep(.49, .7, c + belt);
}
void main(){
  vec3 n = normalize(vN), v = normalize(vV);
  float d = dot(n, uSun), day = smoothstep(-.1, .2, d), nv = max(dot(n, v), 0.);
  vec3 alb = texture2D(tMap, vUv).rgb;
  float water = smoothstep(0., .02, alb.b - max(alb.r, alb.g) * 1.15);
  // 구름: 땅보다 아주 조금 빨리 돈다 (약 2시간에 한 바퀴 더)
  float ca = uT * .0009, cs = sin(ca), cc = cos(ca);
  vec3 dO = normalize(vO); dO.xz = mat2(cc, -cs, cs, cc) * dO.xz;
  float cl = cloudAt(dO);
  vec3 sunC = mix(vec3(1., .6, .38), vec3(1.), smoothstep(0., .16, d));   // 낮밤 경계에서는 노을빛
  vec3 c = alb * (max(d, 0.) * 1.5 + .008) * (1. - .3 * cl);                  // 구름 밑은 조금 어둡다
  vec3 h = normalize(uSun + v);                                              // 바다에 비친 해: 가운데는 또렷하고 둘레로 넓게 번진다
  float nh = max(dot(n, h), 0.);
  c += vec3(1., .93, .8) * (pow(nh, 140.) * 1.3 + pow(nh, 22.) * .16) * water * (1. - cl) * step(0., d);
  c = mix(c * sunC, vec3(.96, .97, 1.) * sunC * (max(d, 0.) * 1.45 + .012), cl * .93);
  // 밤 쪽 도시 불빛 (구름 밑은 흐리게 번진다)
  float ngt = texture2D(tNight, vUv).r;   // 한 채널로 올린 사진이라 밝기 곡선(sRGB)을 여기서 푼다
  float li = (ngt <= .04045 ? ngt / 12.92 : pow((ngt + .055) / 1.055, 2.4)) * uNight;
  c += vec3(1., .7, .36) * pow(li, 1.25) * 3. * (1. - day) * (1. - .75 * cl);
  // 대기: 낮 쪽은 푸른 기운이 얹히고, 가장자리로 갈수록 두꺼운 공기를 지나 더 푸르고 밝다
  float rim = pow(1. - nv, 3.);
  vec3 air = mix(vec3(.62, .3, .14), vec3(.26, .5, 1.), smoothstep(-.02, .1, d));
  c = c * (1. - .45 * rim) + air * (rim * 1.05 + .07) * smoothstep(-.1, .16, d);
  gl_FragColor = vec4(c * uReady, 1.);
}`;
// 지구 밖으로 번지는 대기: 조금 큰 공의 안쪽 면을 더해 그린다 — 땅과 만나는 곳이 가장 밝고 바깥으로 갈수록 스러진다 (바깥 면을 쓰면 떨어진 고리처럼 보였다)
export const AIR_FS = /* glsl */`
varying vec3 vN, vV; uniform vec3 uSun;
void main(){
  vec3 n = normalize(vN), v = normalize(vV);
  float k = clamp(-dot(n, v) / .29, 0., 1.), d = dot(n, uSun);
  vec3 col = mix(vec3(.7, .32, .13), vec3(.26, .5, 1.), smoothstep(-.03, .1, d));
  gl_FragColor = vec4(col * pow(k, 2.4) * smoothstep(-.13, .14, d) * 1.2, 1.);
}`;
