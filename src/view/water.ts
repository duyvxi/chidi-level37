/**
 * 池水 Shader（v1.2）：蓝色透明水面
 * - 俯视较透（浅 α 0.26 / 深 α 0.36），掠射角菲涅尔升到 0.72；
 * - 流动的细波高光 + 淡焦散纹；颜色透过水面看到池底马赛克。
 * 无屏幕空间折射（移动端性能），靠透明度/颜色/高光表现深度。
 */
import * as THREE from 'three';

export interface WaterOptions {
  kind: 'shallow' | 'deep';
  time: { value: number };
  fogColor: THREE.Color;
  fogDensity: number;
}

export function makeWaterMaterial(o: WaterOptions): THREE.ShaderMaterial {
  const deep = o.kind === 'deep';
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: o.time,
      uColDeep: { value: new THREE.Color(deep ? '#0f6ea6' : '#2f9cc6') },
      uColShallow: { value: new THREE.Color(deep ? '#2b93c9' : '#6fc6df') },
      uAlphaTop: { value: deep ? 0.36 : 0.26 },
      uAlphaFres: { value: 0.72 },
      uHi: { value: new THREE.Color('#e8fbff') },
      uFogColor: { value: o.fogColor.clone() },
      uFogDensity: { value: o.fogDensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColDeep;
      uniform vec3 uColShallow;
      uniform float uAlphaTop;
      uniform float uAlphaFres;
      uniform vec3 uHi;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;
        float n1 = vnoise(p * 0.85 + vec2(t * 0.10, -t * 0.07));
        float n2 = vnoise(p * 2.1 - vec2(t * 0.16, t * 0.12));
        float n3 = vnoise(p * 5.2 + vec2(-t * 0.22, t * 0.18));
        // 细波亮纹（水下焦散透到水面）
        float veins = pow(max(0.0, n2 * 0.7 + n3 * 0.45 - 0.52), 2.2) * 2.4;
        float sparkle = pow(max(0.0, n3 - 0.68) * 3.0, 2.0);

        vec3 col = mix(uColDeep, uColShallow, smoothstep(0.25, 0.85, n1));
        col += uHi * (veins * 0.30 + sparkle * 0.35);

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
        col = mix(col, vec3(0.72, 0.86, 0.93), fres * 0.45);
        float alpha = mix(uAlphaTop, uAlphaFres, fres);
        // 近岸很浅处略透一点
        alpha -= 0.04 * (1.0 - fres);

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}
