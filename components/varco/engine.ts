/*
  Il viaggio della Home: le riprese vere scorrono con la pagina e ogni luogo si apre sul successivo con un gesto suo.
  Ogni clip contiene nello stesso file il colore (sopra) e la profondità di ogni fotogramma (sotto a sinistra, calcolata
  con Depth Anything V2 Small): il vicino si muove più del lontano e i passaggi seguono la forma del luogo.
  - cielo → Monviso: le nuvole diventano isobare e si aprono dove sono sottili
  - Monviso → camoscio: se ne va prima il cielo, poi le montagne lontane, per ultimo il primo piano
  - camoscio → Fenestrelle: la roccia e il camoscio diventano la porta
  - Fenestrelle → Grinzane: la pagina si strappa dal basso
  - Grinzane → Tenerife: le colline si aprono a filari, come le vigne
  Davanti al fronte il luogo che lasci diventa la sua mappa a curve di livello.
  Fluidità: clip a 60 fotogrammi al secondo; il video non si riproduce mai, salta al fotogramma che serve e i due fotogrammi
  che racchiudono la posizione esatta si sfumano, così anche scorrendo piano il movimento resta continuo.
*/

export type VarcoScene = { sky?: true; video?: string; ptIn?: [number, number]; ptOut?: [number, number]; drift?: number };
export type VarcoState = { A: number; B: number; p: number; L: number; end: boolean; enter: number; visible: boolean };

type Vid = HTMLVideoElement & { _req: number; _fresh: boolean; _last: number; _n: number };
type Tex = WebGLTexture & { _ok?: boolean };
type Pair = { cur: Tex; prev: Tex; curF: number; prevF: number };

const HOLD = 0.42; // parte di ogni tratto in cui si vive il luogo, prima del varco
const ASP = 16 / 9;
const FPS = 60;
const STEP = 1 / FPS;

export function startVarco(opts: {
  canvas: HTMLCanvasElement;
  section: HTMLElement;
  scenes: VarcoScene[];
  onFrame?: (s: VarcoState) => void;
}): () => void {
  const { canvas: cv, section, scenes: SCENES, onFrame } = opts;
  const LAST = SCENES.length - 1;
  const gl = cv.getContext("webgl", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) return () => {};
  const deriv = gl.getExtension("OES_standard_derivatives");

  const VS = `attribute vec2 p; varying vec2 v; void main(){ v = p*.5 + .5; gl_Position = vec4(p, 0., 1.); }`;
  const FS = `${deriv ? "#extension GL_OES_standard_derivatives : enable\n#define DERIV 1" : ""}
precision highp float;
varying vec2 v;
uniform sampler2D TA, TB, TA0, TB0; // ogni clip: colore sopra (2/3 dell'altezza), profondità sotto a sinistra. *0 = fotogramma precedente
uniform float FA, FB;               // quanto si è già passati dal fotogramma precedente a quello attuale
uniform vec2 KA, KB, SA, SB;        // proporzioni di copertura, punti di passaggio sullo schermo
uniform float P, LA, Tm, DRA;
uniform int SKY, MODE;

float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), u.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), u.x), u.y); }
float fb(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a*n(p); p = p*2.03 + 17.1; a *= .5; } return s; }
vec2 mirror(vec2 uv){ return 1. - abs(1. - mod(uv, 2.)); }
vec2 tx(vec2 c, vec2 k){ return mirror((c - .5)*k + .5); }
vec3 colT(sampler2D T, vec2 uv){ uv = clamp(uv, vec2(.001, .003), vec2(.999, .999)); return texture2D(T, vec2(uv.x, (1. + 2.*uv.y)/3.)).rgb; }
float depT(sampler2D T, vec2 uv){ uv = clamp(uv, vec2(.003, .006), vec2(.997, .994)); return texture2D(T, vec2(uv.x*.5, uv.y/3.)).r; }

// il cielo: le nuvole hanno una "profondità" che diventa isobare
vec3 skyCol(vec2 c){ vec3 col = mix(vec3(.97,.95,.91), vec3(.74,.83,.91), smoothstep(.15, 1., c.y)); float d = fb(vec2(c.x*2.2 + Tm*.012, c.y*3.4 - Tm*.006)); return mix(col, vec3(1.), smoothstep(.38, .78, d)*smoothstep(1.05, .2, c.y)*.92); }
float skyDep(vec2 c){ return fb(vec2(c.x*2.2 + Tm*.012, c.y*3.4 - Tm*.006)); }

// un luogo in profondità: il vicino si sposta più del lontano.
// L è il momento della vita del luogo, DR quanto la camera scivola in più, Z l'avanzata extra verso il punto.
vec2 place(vec2 v, vec2 s, float L, float DR, float Z, sampler2D T, vec2 K, out float d){
  vec2 off = vec2((L - .5)*.05, (.5 - L)*.012) * DR;
  vec2 c = v; d = .5;
  for (int i = 0; i < 3; i++) {
    d = depT(T, tx(c, K));
    float z = 1.06 * (1. + .06*L*DR*(.4 + d)) * (1. + Z*(1. + .6*d));
    c = s + (v - s - off*(d - .3)) / z;
  }
  return c;
}

void main(){
  float p = clamp(P, 0., 1.);
  float e = p*p*(3. - 2.*p);

  // luogo che lasci: la camera avanza verso il suo punto, il vicino cresce più del lontano (resta sempre dentro il fotogramma)
  float dA; vec2 cA; vec3 a;
  if (SKY == 1) { cA = SA + (v - SA)/(1. + .45*e); a = skyCol(cA); dA = skyDep(cA); }
  else { cA = place(v, SA, LA, DRA, .5*e, TA, KA, dA); vec2 uA = tx(cA, KA); a = mix(colT(TA0, uA), colT(TA, uA), FA); }
  if (p <= 0.) { gl_FragColor = vec4(a, 1.); return; }

  // luogo in cui entri: arriva più vicino e si posa nella sua inquadratura
  float dB; vec2 cB = place(v, SB, 0., 0., 0., TB, KB, dB);
  cB = SB + (cB - SB) / (1. + .45*(1. - e)*(1. + .3*dB));
  vec2 uB = tx(cB, KB); vec3 b = mix(colT(TB0, uB), colT(TB, uB), FB);

  // ogni passaggio ha il suo gesto, legato alla forma del luogo
  float nz = (fb(v*4.2 + Tm*.03) - .5);
  float m;
  if (MODE == 0)      m = (dA - .22) / .62 + nz*.14;                       // le nuvole si aprono dove sono più sottili
  else if (MODE == 1) m = dA*1.05 + nz*.12;                                 // si apre il cielo, poi le montagne lontane, per ultimo il vicino
  else if (MODE == 2) m = (1. - dA)*1.05 + nz*.12;                          // il camoscio e la roccia diventano la porta
  else if (MODE == 3) m = 1. - ((1. - v.y) * 1.02 + (fb(vec2(v.x*22., 3.)) - .5)*.07 + nz*.06); // la pagina si strappa dal basso
  else {
    // le colline si aprono a filari, seguendo le curve di livello come le vigne: un filare va, quello dopo torna
    float row = floor(dA * 9.);
    float dir = mod(row, 2.) < 1. ? v.x : 1. - v.x;
    m = (1. - dA)*.6 + dir*.4 + nz*.04;
  }
  float Rr = mix(-.14, 1.2, pow(p, 1.08));
  // fronte vivo: ogni pixel passa nel suo istante
  float jit = (h(floor(gl_FragCoord.xy)) - .5) * .05;
  float inside = step(m + jit, Rr);

  // davanti al fronte il luogo che lasci si spegne nelle sue curve di livello
  float conv = (1. - smoothstep(Rr + .03, Rr + .42, m)) * smoothstep(.0, .18, p);
  float zl = dA * 26.;
  #ifdef DERIV
  float w = fwidth(zl) + 1e-4;
  #else
  float w = .06;
  #endif
  float minor = 1. - smoothstep(0., 1.3*w, abs(fract(zl + .5) - .5));
  float major = 1. - smoothstep(0., 1.8*w, abs(fract(zl/5. + .5) - .5)*5.);
  vec3 base = mix(vec3(dot(a, vec3(.3, .55, .15))), vec3(.06, .1, .08), .78);
  vec3 mapA = base + vec3(.62, .83, .68) * (minor*.55 + major*.95);
  vec3 col = mix(a, mapA, conv);

  float dist = m - Rr;
  if (MODE == 3) {
    // bordo di carta strappata: fibre chiare sul lato che se ne va, un'ombra leggera sul luogo nuovo
    b *= 1. - .35*(1. - smoothstep(0., .05, -dist)) * step(dist, 0.);
    col = mix(col, b, inside);
    float fiber = step(0., dist) * (1. - smoothstep(0., .018 + .02*fb(v*vec2(40., 9.)), dist));
    col = mix(col, vec3(.95, .93, .88), fiber * (.75 + .25*h(floor(gl_FragCoord.xy*.5))));
  } else {
    col = mix(col, b, inside);
    // bordo vivo: pixel che brillano e si spengono, come polvere controsole
    float band = 1. - smoothstep(0., .05, abs(dist));
    float tw = h(floor(gl_FragCoord.xy) + floor(Tm*14.));
    float star = step(.993, h(floor(gl_FragCoord.xy*.5) + floor(Tm*6.))) * (1. - smoothstep(0., .09, abs(dist)));
    float live = smoothstep(.0, .05, p) * (1. - smoothstep(.9, 1., p));
    col += vec3(1., .96, .86) * (step(.82, tw)*band*.9 + star*1.3) * live;
    col += vec3(.95, .9, .75) * band * .14 * live;
  }
  gl_FragColor = vec4(col, 1.);
}`;

  const sh = (t: number, s: string) => {
    const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o));
    return o;
  };
  const pr = gl.createProgram()!;
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U: Record<string, WebGLUniformLocation | null> = {};
  ["TA", "TB", "TA0", "TB0", "FA", "FB", "KA", "KB", "SA", "SB", "P", "LA", "Tm", "DRA", "SKY", "MODE"].forEach((k) => (U[k] = gl.getUniformLocation(pr, k)));
  gl.uniform1i(U.TA, 0); gl.uniform1i(U.TB, 1); gl.uniform1i(U.TA0, 2); gl.uniform1i(U.TB0, 3);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  let alive = true;
  const urls: string[] = [];
  const vids: (Vid | null)[] = SCENES.map(() => null);

  // la clip si scarica intera e si usa da memoria: così si può saltare a qualsiasi fotogramma, con qualunque server
  async function mkVideo(src: string): Promise<Vid | null> {
    const v = document.createElement("video") as Vid;
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
    v._req = 0; v._fresh = false; v._last = 0; v._n = 1;
    v.addEventListener("seeked", () => { v._fresh = true; });
    try {
      const r = await fetch(src); if (!r.ok) throw new Error(String(r.status));
      const u = URL.createObjectURL(await r.blob()); urls.push(u); v.src = u;
    } catch (e) { console.error("video", src, e); return null; }
    await new Promise<void>((ok) => {
      if (v.readyState >= 2) ok(); else v.addEventListener("loadeddata", () => ok(), { once: true });
      v.addEventListener("error", () => ok(), { once: true });
      // Safari mostra i fotogrammi di un video fermo solo dopo un primo play
      const pl = v.play(); if (pl) pl.then(() => v.pause()).catch(() => {});
    });
    v.pause(); v.currentTime = 0.3 * STEP; v._req = 0;
    v._n = Math.max(1, Math.round(v.duration * FPS));
    return v;
  }
  // in avanti si chiede il fotogramma subito dopo la posizione, indietro quello prima: i due fotogrammi in memoria la racchiudono
  const want = (v: Vid, t: number) => {
    const x = t * FPS, dir = x >= v._last ? 1 : -1; v._last = x;
    const n = Math.min(v._n - 1, Math.max(0, dir > 0 ? Math.ceil(x) : Math.floor(x)));
    if (!v.seeking && !v._fresh && n !== v._req) { v._req = n; v.currentTime = (n + 0.3) * STEP; }
    return x;
  };
  const mkTex = (): Tex => {
    const t = gl.createTexture()! as Tex; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([236, 238, 236]));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((w) => gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  };
  const put = (t: Tex, v: Vid) => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (t._ok) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGB, gl.UNSIGNED_BYTE, v);
    else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); t._ok = true; }
  };
  const tex: (Pair | null)[] = SCENES.map((s) => (s.sky ? null : { cur: mkTex(), prev: mkTex(), curF: -1, prevF: -1 }));
  const upload = (i: number) => {
    const v = vids[i], T = tex[i]; if (!v || !T || !v._fresh || v.readyState < 2) return;
    if (T.curF < 0) { put(T.cur, v); put(T.prev, v); T.curF = T.prevF = v._req; }
    else { const t = T.prev; T.prev = T.cur; T.cur = t; put(t, v); T.prevF = T.curF; T.curF = v._req; }
    v._fresh = false;
  };
  const blendOf = (T: Pair, x: number) => {
    const span = T.curF - T.prevF;
    if (span === 0 || Math.abs(span) > 2) return 1; // dopo un salto lungo niente sfumatura
    return Math.min(1, Math.max(0, (x - T.prevF) / span));
  };

  let W = 1, H = 1;
  const resize = () => {
    // i video sono larghi 960: oltre ~2,2 milioni di pixel non si aggiunge dettaglio, si spende soltanto
    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    dpr = Math.min(dpr, Math.sqrt(2.2e6 / (innerWidth * innerHeight)));
    W = cv.width = Math.round(cv.clientWidth * dpr); H = cv.height = Math.round(cv.clientHeight * dpr);
    gl.viewport(0, 0, W, H);
  };
  const coverK = (): [number, number] => { const sa = W / H; return sa > ASP ? [1, ASP / sa] : [sa / ASP, 1]; };
  const toScreen = (pt: [number, number]) => { const k = coverK(), t = [pt[0], 1 - pt[1]]; return [(t[0] - 0.5) / k[0] + 0.5, (t[1] - 0.5) / k[1] + 0.5]; };
  const bind = (unit: number, t: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };

  // tratto in cui ogni luogo è visibile: da quando entra a quando ha finito di aprirsi sul successivo
  const from = (i: number) => (i === 0 ? 0 : i - 1 + HOLD);
  const to = (i: number) => (i === LAST ? LAST + HOLD : i + 1);

  let smooth = -1, lastNow = 0, raf = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const r = section.getBoundingClientRect();
    const vh = innerHeight;
    const visible = r.bottom > 0 && r.top < vh;
    const enter = Math.min(1, Math.max(0, (vh - r.top) / vh));
    const span = Math.max(1, r.height - vh);
    const target = Math.min(1, Math.max(0, -r.top / span));
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000)); lastNow = now;
    smooth = smooth < 0 || !visible ? target : smooth + (target - smooth) * (1 - Math.exp(-dt * 5.4));

    const g = smooth * (LAST + HOLD);
    const k = Math.min(LAST - 1, Math.floor(g));
    const local = g - k;
    const end = g >= LAST;
    const L = end ? Math.min(1, (g - LAST) / HOLD) : Math.min(1, local / HOLD);
    const p = end ? 0 : Math.max(0, (local - HOLD) / (1 - HOLD));
    const A = end ? LAST : k, B = end ? LAST : k + 1;
    onFrame?.({ A, B, p, L, end, enter, visible });
    if (!visible) return; // fuori schermo non si disegna

    const mixes = [1, 1];
    [A, B].forEach((i, j) => {
      const v = vids[i], T = tex[i]; if (!v || !T || !v.duration) return;
      const u = Math.min(1, Math.max(0, (g - from(i)) / (to(i) - from(i))));
      upload(i);
      const x = want(v, u * (v._n - 1) * STEP);
      mixes[j] = blendOf(T, x);
    });

    gl.uniform1f(U.Tm, now / 1000);
    const skyA = !!SCENES[A].sky;
    gl.uniform1i(U.SKY, skyA ? 1 : 0);
    const tA = (skyA ? tex[1] : tex[A])!, tB = tex[B]!;
    bind(0, tA.cur); bind(1, tB.cur); bind(2, tA.prev); bind(3, tB.prev);
    gl.uniform1f(U.FA, mixes[0]); gl.uniform1f(U.FB, mixes[1]);
    gl.uniform2fv(U.KA, skyA ? [1, 1] : coverK()); gl.uniform2fv(U.KB, coverK());
    gl.uniform2fv(U.SA, toScreen(skyA ? SCENES[1].ptIn! : SCENES[A].ptOut!));
    gl.uniform2fv(U.SB, toScreen(SCENES[B].ptIn || [0.5, 0.5]));
    gl.uniform1f(U.DRA, skyA ? 0 : SCENES[A].drift ?? 0);
    gl.uniform1f(U.P, p); gl.uniform1f(U.LA, L); gl.uniform1i(U.MODE, A);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  resize();
  const ro = new ResizeObserver(resize); ro.observe(cv);
  raf = requestAnimationFrame(frame);

  // i luoghi si scaricano uno dopo l'altro, nell'ordine del viaggio: il primo è pronto presto
  (async () => {
    for (let i = 0; i < SCENES.length && alive; i++) {
      const s = SCENES[i]; if (!s.video) continue;
      const v = await mkVideo(s.video);
      if (!alive) break;
      vids[i] = v;
    }
  })();

  return () => {
    alive = false;
    cancelAnimationFrame(raf); ro.disconnect();
    vids.forEach((v) => { if (v) { v.removeAttribute("src"); v.load(); } });
    urls.forEach((u) => URL.revokeObjectURL(u));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
