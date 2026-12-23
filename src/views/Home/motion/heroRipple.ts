/**
 * E2 Hero 鼠标水波：在 Hero 背景画一层细点阵，鼠标划过时用 WebGL 片元着色器做折射位移与环形波纹。
 * 触屏、减少动态效果、省流量或 WebGL 不可用时退回静态点阵（2D 画布）。画布纯装饰，aria-hidden。
 */
import { cssColorToRgb, cssVar, isCoarsePointer, prefersReducedMotion, saveData } from './env'

const MAX_DROPS = 18
const DROP_LIFE = 1.5
const DOT_GAP = 22
const DOT_RADIUS = 1.1
const MAX_DPR = 1.5

const VERTEX = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = (aPosition + 1.0) * 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`

const FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uImage;
uniform vec2 uSize;
uniform vec4 uDrops[${MAX_DROPS}];
uniform vec2 uDirections[${MAX_DROPS}];
uniform int uCount;
uniform vec3 uTint;
uniform float uScale;

void main() {
  vec2 point = vUv * uSize;
  vec2 displacement = vec2(0.0);
  float shimmer = 0.0;
  float spread = 14500.0 * uScale * uScale;
  for (int i = 0; i < ${MAX_DROPS}; i++) {
    if (i >= uCount) break;
    vec2 delta = point - uDrops[i].xy;
    float dist = length(delta);
    float age = uDrops[i].z;
    float fade = max(0.0, 1.0 - age / ${DROP_LIFE.toFixed(1)});
    float brush = exp(-dist * dist / spread) * fade * fade * uDrops[i].w;
    float ripple = sin(dist * 0.085 / uScale - age * 17.0);
    displacement += uDirections[i] * brush * 11.0 * uScale;
    displacement += normalize(delta + vec2(0.001)) * brush * ripple * 4.5 * uScale;
    shimmer += max(0.0, ripple) * brush;
  }
  vec3 color = texture2D(uImage, (point - displacement) / uSize).rgb;
  color = mix(color, uTint, min(shimmer * 0.05, 0.06));
  gl_FragColor = vec4(color, 1.0);
}`

interface Drop {
  x: number
  y: number
  born: number
  strength: number
  dx: number
  dy: number
}

function drawDots(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
  bg: string,
  dot: string,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = dot
  const gap = DOT_GAP * scale
  const radius = DOT_RADIUS * scale
  const offsetX = (width % gap) / 2
  for (let y = gap / 2; y < height; y += gap) {
    for (let x = offsetX; x < width; x += gap) {
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

/** 在 host 内铺满 canvas；返回清理函数。 */
export function setupHeroRipple(canvas: HTMLCanvasElement, host: HTMLElement): () => void {
  const bg = getComputedStyle(host).backgroundColor || cssVar('--background')
  const dot = cssVar('--border')
  const texture = document.createElement('canvas')
  const textureCtx = texture.getContext('2d')
  if (!textureCtx) return () => {}

  const interactive = !prefersReducedMotion() && !isCoarsePointer() && !saveData()
  const gl = interactive
    ? canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' })
    : null

  // 静态退路：直接把点阵画在可见画布上。
  if (!gl) {
    const ctx = canvas.getContext('2d')
    const paint = () => {
      const scale = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      canvas.width = Math.max(1, Math.round(host.clientWidth * scale))
      canvas.height = Math.max(1, Math.round(host.clientHeight * scale))
      if (ctx) drawDots(ctx, canvas.width, canvas.height, scale, bg, dot)
    }
    paint()
    const resize = new ResizeObserver(paint)
    resize.observe(host)
    return () => resize.disconnect()
  }

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
  }
  const vertex = compile(gl.VERTEX_SHADER, VERTEX)
  const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT)
  const program = gl.createProgram()
  if (!vertex || !fragment || !program) return () => {}
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return () => {}
  gl.useProgram(program)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'aPosition')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const uSize = gl.getUniformLocation(program, 'uSize')
  const uDrops = gl.getUniformLocation(program, 'uDrops[0]')
  const uDirections = gl.getUniformLocation(program, 'uDirections[0]')
  const uCount = gl.getUniformLocation(program, 'uCount')
  const uTint = gl.getUniformLocation(program, 'uTint')
  const uScale = gl.getUniformLocation(program, 'uScale')
  gl.uniform3fv(uTint, cssColorToRgb(cssVar('--primary')))

  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  let scale = 1
  const drops: Drop[] = []
  const dropData = new Float32Array(MAX_DROPS * 4)
  const directionData = new Float32Array(MAX_DROPS * 2)
  let frame = 0
  let last: { x: number; y: number; t: number } | null = null

  function render(now: number) {
    frame = 0
    while (drops.length && (now - drops[0]!.born) / 1000 > DROP_LIFE) drops.shift()
    drops.forEach((drop, i) => {
      dropData.set([drop.x, drop.y, (now - drop.born) / 1000, drop.strength], i * 4)
      directionData.set([drop.dx, drop.dy], i * 2)
    })
    gl!.uniform4fv(uDrops, dropData)
    gl!.uniform2fv(uDirections, directionData)
    gl!.uniform1i(uCount, drops.length)
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4)
    if (drops.length) frame = requestAnimationFrame(render)
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render)
  }

  function resize() {
    scale = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    const width = Math.max(1, Math.round(host.clientWidth * scale))
    const height = Math.max(1, Math.round(host.clientHeight * scale))
    canvas.width = texture.width = width
    canvas.height = texture.height = height
    drawDots(textureCtx!, width, height, scale, bg, dot)
    gl!.viewport(0, 0, width, height)
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGB, gl!.RGB, gl!.UNSIGNED_BYTE, texture)
    gl!.uniform2f(uSize, width, height)
    gl!.uniform1f(uScale, scale)
    schedule()
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    const rect = host.getBoundingClientRect()
    const x = (event.clientX - rect.left) * scale
    // WebGL 原点在左下角。
    const y = (rect.bottom - event.clientY) * scale
    const now = performance.now()
    if (last) {
      const dx = x - last.x
      const dy = y - last.y
      const distance = Math.hypot(dx, dy)
      if (distance < 18 * scale && now - last.t < 40) return
      const speed = Math.min(distance / Math.max(now - last.t, 16) / scale, 2.5)
      drops.push({
        x,
        y,
        born: now,
        strength: 0.25 + speed * 0.2,
        dx: distance ? dx / distance : 0,
        dy: distance ? dy / distance : 0,
      })
      if (drops.length > MAX_DROPS) drops.shift()
      schedule()
    }
    last = { x, y, t: now }
  }

  function onPointerLeave() {
    last = null
  }

  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  host.addEventListener('pointermove', onPointerMove, { passive: true })
  host.addEventListener('pointerleave', onPointerLeave)

  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    host.removeEventListener('pointermove', onPointerMove)
    host.removeEventListener('pointerleave', onPointerLeave)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
