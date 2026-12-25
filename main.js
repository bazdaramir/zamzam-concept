/* Zamzam, unofficial concept by Bellona.
   One WebGL canvas sits behind the whole page. Text is always real HTML. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const fa = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const mix32 = n => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return ((n ^ (n >>> 15)) >>> 1) % 2147483645 + 1; };
const rng = (seed, _ = seed = mix32(seed + 101)) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

const params = new URLSearchParams(location.search);
const REDUCED = matchMedia('(prefers-reduced-motion:reduce)').matches;
const small = () => innerWidth < 768;
const weak = small() || matchMedia('(pointer:coarse)').matches;
let tier = params.get('q') || (weak ? 'low' : 'high');       // high: transmission + bloom, low: fake refraction

const FLAVOURS = [
  { id: 'f-lemon',  name: 'لیموناد', bg: '#E9E04B', liq: [.92, .78, .05],   cloud: .30, dens: 1.7, dark: true },
  { id: 'f-cola',   name: 'کولا',    bg: '#3A140C', liq: [.36, .115, .028], cloud: 0,   dens: 3.6, dark: false },
  { id: 'f-orange', name: 'پرتقالی', bg: '#FF7A1A', liq: [1, .33, .012],    cloud: .34, dens: 2.0, dark: true },
  { id: 'f-pom',    name: 'انار',    bg: '#A3121F', liq: [.78, .02, .035],  cloud: .12, dens: 1.7, dark: false },
  { id: 'f-berry',  name: 'شاتوت',   bg: '#561024', liq: [.42, .012, .07],  cloud: .1,  dens: 2.0, dark: false },
  { id: 'f-mojito', name: 'موهیتو',  bg: '#8FBF63', liq: [.52, .80, .20],   cloud: .16, dens: 1.5, dark: true },
];
// the hero is the real glass Limonade: green bottle, deep green inside
const HERO = { bg: '#103F14', liq: [.15, .60, .03], cloud: 0, dens: .92, dark: false };
const REST_BG = '#260c06';

/* ------------------------------------------------------------------ loader */
const loader = { total: 0, done: 0 };
const pctEl = $('#pct'), loadEl = $('#loader'), fillEl = $('.loader-fill');
function tick(w = 1) {
  loader.done += w;
  const p = clamp(loader.done / loader.total);
  pctEl.textContent = fa(Math.round(p * 100));
  fillEl.style.transform = `scaleY(${p})`;
  loadEl.setAttribute('aria-valuenow', Math.round(p * 100));
}
const breathe = () => new Promise(r => setTimeout(r, 0));

const MODS = {
  three: 'three',
  env: 'three/addons/environments/RoomEnvironment.js',
  comp: 'three/addons/postprocessing/EffectComposer.js',
  rp: 'three/addons/postprocessing/RenderPass.js',
  bloom: 'three/addons/postprocessing/UnrealBloomPass.js',
  out: 'three/addons/postprocessing/OutputPass.js',
  smaa: 'three/addons/postprocessing/SMAAPass.js',
  sp: 'three/addons/postprocessing/ShaderPass.js',
  bgu: 'three/addons/utils/BufferGeometryUtils.js',
};

boot().catch(err => {
  console.warn('3D scene unavailable, showing the plain page.', err);
  document.body.classList.add('no-gl');
  document.body.classList.remove('is-loading');
  FLAVOURS.forEach(f => $('#' + f.id).style.setProperty('--bg', f.bg));
  loadEl.remove();
  $$('.pull,.bubbles').forEach(e => e.remove());
});

async function boot() {
  const keys = Object.keys(MODS);
  loader.total = keys.length + 1 /*font*/ + 4 /*textures*/ + 3 /*geometry*/ + 3 /*compile + first frame*/;
  const M = {};
  await Promise.all([
    ...keys.map(k => import(MODS[k]).then(m => { M[k] = m; tick(); })),
    Promise.race([document.fonts.load('900 40px Vazirmatn', 'زمزم'), new Promise(r => setTimeout(r, 6000))]).then(() => tick()),
  ]);
  await start(M);
}

/* =================================================================== scene */
async function start(M) {
  const THREE = M.three;
  const { gsap, ScrollTrigger } = window;
  gsap.registerPlugin(ScrollTrigger);
  const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const col = h => new THREE.Color(h);

  const canvas = $('#gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x0c0402);
  renderer.debug.checkShaderErrors = params.has('debug');
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(32, 1, .01, 60);

  /* ---- colours that survive ACES: find the linear value that tone-maps to a given hex */
  const aces = ([r, g, b]) => {
    const f = v => (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .432951) + .238081);
    r /= .6; g /= .6; b /= .6;
    const a = f(.59719 * r + .35458 * g + .04823 * b), c = f(.076 * r + .90834 * g + .01566 * b), d = f(.0284 * r + .13383 * g + .83777 * b);
    return [1.60475 * a - .53108 * c - .07367 * d, -.10208 * a + 1.10813 * c - .00605 * d, -.00327 * a - .07276 * c + 1.07602 * d].map(v => clamp(v));
  };
  const unAces = hex => {
    const t = col(hex).toArray(); const x = t.map(v => v + .02);
    for (let i = 0; i < 160; i++) { const y = aces(x); for (let k = 0; k < 3; k++) x[k] = clamp(x[k] * Math.pow((t[k] + .004) / (y[k] + .004), .6), 0, 6); }
    return new THREE.Color().setRGB(...x, THREE.LinearSRGBColorSpace);
  };
  [HERO, ...FLAVOURS].forEach(f => { f.lin = unAces(f.bg); f.liqC = new THREE.Color().setRGB(...f.liq, THREE.LinearSRGBColorSpace); });
  const REST = [
    { bg: '#4d4706', liq: [.90, .82, .10], cloud: .10, dens: 1.2, d: 1 }, { bg: '#7a0f38', liq: [.80, .08, .22], cloud: .10, dens: 1.5 }, { bg: '#17120f', liq: [.36, .115, .028], cloud: 0, dens: 3.6 },
    { bg: '#7c2204', liq: [.95, .42, .03], cloud: .12, dens: 1.6 }, { bg: '#4c5a5e', liq: [.95, .94, .88], cloud: .95, dens: .5, d: 1 }, { bg: '#24501c', liq: [.55, .85, .25], cloud: .25, dens: 1.2, d: 1 }, { bg: '#0f4358', liq: [.80, .93, .97], cloud: .03, dens: .5, d: 1 },
  ];
  REST.forEach(r => { r.lin = unAces(r.bg); r.liqC = new THREE.Color().setRGB(...r.liq, THREE.LinearSRGBColorSpace); });
  const restNow = { lin: REST[0].lin.clone(), liqC: REST[0].liqC.clone(), cloud: REST[0].cloud, dens: REST[0].dens, dark: false, inkD: 1 }; let restPick = 0;

  /* ---------------------------------------------------- shared shader world */
  // A tiny analytic room: tiled wall, steel table and one tungsten lamp.
  // The wall, the table reflections and the fake refraction all read from it.
  const G = {
    uTime: { value: 0 }, uLamp: { value: V3(-2.1, 2.75, -1.1) }, uLampC: { value: new THREE.Color(1, .52, .215) }, uLampI: { value: 2.2 },
    uStudio: { value: 0 }, uBgA: { value: HERO.lin.clone() }, uBgB: { value: HERO.lin.clone() },
    uLevel: { value: -.5 }, uResY: { value: 1 },
    uLiqA: { value: HERO.liqC.clone() }, uLiqB: { value: HERO.liqC.clone() },
    uCloud: { value: new THREE.Vector2(0, 0) }, uDens: { value: new THREE.Vector2(1.25, 1.25) },
    uBot: { value: new THREE.Vector4(0, 1, 1, 1) }, uTab: { value: HERO.liqC.clone() },   // x0, spacing, count, strength
  };
  const WALL_Z = -2.3;
  const WORLD = /* glsl */`
    uniform float uTime,uLampI,uStudio,uLevel,uResY; uniform vec3 uLamp,uLampC,uBgA,uBgB,uLiqA,uLiqB; uniform vec3 uTab; uniform vec2 uCloud,uDens; uniform vec4 uBot;
    float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    vec2 gC=vec2(0.);
    vec3 cell(vec2 p){vec2 i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(float(x),float(y));vec2 o=vec2(h21(i+g),h21(i+g+17.3));float d=length(g+o-f);if(d<a){b=a;a=d;id=h21(i+g+5.1);}else if(d<b)b=d;}return vec3(a,b-a,id);}
    vec3 bub(vec2 p,float grow){vec2 i=floor(p),f=fract(p);vec3 k=vec3(2.,-1.,0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(float(x),float(y));vec2 o=vec2(h21(i+g),h21(i+g+17.3));float id=h21(i+g+5.1),r=(.20+.34*fract(id*7.31))*clamp(grow*2.2-id*1.1,0.,1.);vec2 v=f-g-o;float d=length(v)/max(r,.001);if(d<1.&&id>k.y){k=vec3(d,id,r);gC=v/r;}}return k;}
    float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
    vec3 wallRad(vec2 p,vec3 rd,float blur){
      const float TS=.56; vec2 q=p/TS; q.y+=.18; vec2 id=floor(q),f=fract(q)-.5,a=abs(f);
      float e=max(a.x,a.y), gr=smoothstep(.482-blur,.494+blur*.6,e)*(1.-blur*2.2);
      float r=h21(id+7.),r2=h21(id.yx+3.);
      vec3 tile=mix(vec3(.80,.70,.52),vec3(.90,.82,.66),r);
      float band=step(abs(id.y-5.),.5); tile=mix(tile,vec3(.085,.040,.024),band);
      vec3 base=mix(tile,vec3(.20,.14,.09),clamp(gr,0.,1.));
      vec3 P=vec3(p,${WALL_Z.toFixed(2)}),L=uLamp-P; float d2=dot(L,L); vec3 l=L/sqrt(d2);
      vec2 bev=sign(f)*smoothstep(.40,.5,a)*.22;
      vec3 n=normalize(vec3((r-.5)*.07+bev.x,(r2-.5)*.07+bev.y,1.));
      float E=max(dot(n,l),0.)/(d2+.12)*uLampI;
      float s=pow(max(dot(n,normalize(l-rd)),0.),mix(240.,40.,blur*2.))*(1.-gr)*.8/(d2*.5+.4);
      return base*(E*uLampC+vec3(.012,.010,.011))+uLampC*s;
    }
    vec3 studioRad(vec2 s,float below){ vec3 c=mix(uBgA,uBgB,below); float g=exp(-length(s-vec2(-.55,.5))*1.05); return c*mix(.50,1.24,g); }
    vec3 world(vec3 ro,vec3 rd,float blur,float below){
      if(uStudio>.5) return studioRad(rd.xy*1.1,below);
      vec3 c;
      float tw=(${WALL_Z.toFixed(2)}-ro.z)/min(rd.z,-1e-3); vec2 w=ro.xy+rd.xy*tw;
      if(rd.z<-.02&&w.y>0.) c=wallRad(w,rd,blur);
      else if(rd.y<-.02){ vec3 h=ro+rd*(-ro.y/rd.y); vec3 L=uLamp-h; float d2=dot(L,L); c=vec3(.22,.17,.13)*(uLampC*uLampI*L.y/(d2*sqrt(d2)+.3)*1.3+.01); }
      else { float k=pow(max(dot(rd,normalize(uLamp-ro)),0.),18.); c=uLampC*(k*2.4+.02); }
      return c;
    }`;
  const CITRUS = /* glsl */`
    float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
    vec3 citrus(vec2 q,float so,vec3 fl,vec3 pi,vec3 ze){
      float r=length(q),a=atan(q.y,q.x)/6.2831853*10.; a+=.13*sin(a*1.2566371+1.)*step(.001,r); float id=floor(a),f=fract(a)-.5,hi=h21(vec2(id+20.,3.));
      float db=(.5-abs(f))*.6283*r-.015, ou=.868-.022*hi-r; float ins=smin(smin(db,ou,.055),r-.07,.03);
      float m=smoothstep(-so,so+.007,ins);
      vec3 v=cell(vec2(f*r*17.+id*7.3,r*6.2+hi*5.+f*f*3.)), v2=cell(vec2(f*r*34.+id*3.1,r*11.+hi*9.));
      float sac=smoothstep(.0,.30,v.y), s2=smoothstep(0.,.35,v2.y);
      vec3 F=fl*mix(.74,1.06,sac)*mix(.94,1.03,s2)*mix(.86,1.14,v.z); F=mix(F,pi,.42*(1.-sac)*smoothstep(.02,.12,ins)+.22*smoothstep(.34,.05,v.x)); F=mix(F,pi,.45*smoothstep(.030,.0,ins));
      vec3 P=pi*(.92+.08*vnoise(q*46.)); vec3 c=mix(P,F,m); return mix(c,ze*(.92+.12*vnoise(q*60.)),smoothstep(.915-so,.965+so,r)); }
    float leafSh(vec2 p,vec2 o,float a,float L){p-=o;float c=cos(a),s=sin(a);p=mat2(c,-s,s,c)*p/L;float w=.27*sin(3.1416*pow(clamp(p.x,0.,1.),.8));return smoothstep(.085,-.085,abs(p.y)-w)*smoothstep(-.03,.10,p.x)*smoothstep(1.04,.90,p.x);}
    // the set behind the bottle: one lamp, and in the citrus scenes that lamp shines through a slice
    vec3 backd(vec2 s,vec3 base,vec2 c,float cit){
      float L=length((s-c)*vec2(.78,1.));
      vec3 dp=base*mix(vec3(.34),vec3(.66,.37,.05),cit), gl=base*mix(vec3(1.36),vec3(1.10,1.06,.80),cit)+cit*vec3(.10,.08,.0); vec3 o=mix(gl,dp,smoothstep(.10,1.95,L));
      vec2 w=s*1.4+vec2(vnoise(s*1.6+uTime*.10),vnoise(s*1.6+9.-uTime*.08))*1.4; float ca=pow(1.-abs(vnoise(w*1.5)*2.-1.),6.)+.6*pow(1.-abs(vnoise(w*2.7+4.)*2.-1.),7.); o+=base*ca*.15*smoothstep(2.3,.5,L);
      if(cit>.01){ vec2 q=(s-c)/.93; float an=.35+uTime*.018+uSpin,cs=cos(an),sn=sin(an); q=mat2(cs,-sn,sn,cs)*q; float r=length(q);
        o+=(base*.6+vec3(.35,.26,.06))*exp(-max(r-1.,0.)*4.5)*.34*cit;
        if(r<1.04){ vec3 pi=base*.42+vec3(1.05,.86,.36)*.62; vec3 f=citrus(q,.010,base*vec3(.98,.70,.16),pi,base*vec3(.96,.58,.10)); f*=mix(1.50,.78,smoothstep(0.,1.,r)); o=mix(o,f,smoothstep(1.012,.988,r)*.90*cit); }
        float sw=sin(uTime*.5)*.03; float ls=max(max(leafSh(s,vec2(-1.95,1.02),-.42+sw,1.05),leafSh(s,vec2(-1.75,1.18),-1.02-sw,.92)),max(leafSh(s,vec2(1.98,-1.05),2.62-sw,1.10),leafSh(s,vec2(1.80,-1.22),2.05+sw,.80)));
        o*=mix(vec3(1.),vec3(.72,.66,.26),ls*.72*cit); }
      return o; }`;
  const use = (sh, extra = {}) => Object.assign(sh.uniforms, G, extra);

  /* --------------------------------------------------------------- textures */
  const texSize = tier === 'high' ? 1024 : 512;
  const drops = makeDroplets(texSize); tick(); await breathe();
  const loadArt = u => new THREE.TextureLoader().loadAsync(u).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; });
  const [printTex, neckTex] = await Promise.all([loadArt('assets/limonade-print.png'), loadArt('assets/limonade-neck.png')]);
  const labelTex = makeLabel(); tick(); await breathe();
  const citrus = { orange: makeCitrus('#f97400', '#ffe3b0', '#e85a00'), lemon: makeCitrus('#ecd400', '#fff4c0', '#e6bd00'), lime: makeCitrus('#8fbf3a', '#f0fad0', '#3f7a22') };
  tick(); await breathe();
  const capTex = makeCapTex(); tick(); await breathe();

  function canvasTex(c, srgb = true) {
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function makeDroplets(N) {
    const R = rng(77), H = new Float32Array(N * N), W = new Float32Array(N * N), k = N / 1024;
    const drop = (cx, cy, r, sy, h) => {
      const ry = r * sy;
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const dx = (x - cx) / r, dy = (y - cy) / ry, d = dx * dx + dy * dy; if (d >= 1) continue;
        const i = ((y % N + N) % N) * N + ((x % N + N) % N), v = Math.sqrt(1 - d) * h * r;
        if (v > H[i]) H[i] = v; W[i] = Math.max(W[i], 1 - d * d);
      }
    };
    for (let i = 0; i < 9; i++) {                                    // clear trails left by drops that already slid
      const x = R() * N, y0 = R() * N, len = (.2 + R() * .5) * N, w = (7 + R() * 8) * k;
      for (let t = 0; t < len; t += 2) { const xx = x + Math.sin(t * .02 / k + i) * 5 * k; for (let d = -w; d < w; d++) { const j = ((Math.floor(y0 + t) % N) * N + ((Math.floor(xx + d) % N + N) % N)); W[j] = Math.max(W[j], .85); } }
      drop(x, y0, w * 1.25, 1.35, .9);
    }
    for (let i = 0; i < 1500; i++) drop(R() * N, R() * N, (2.2 + R() * 3) * k, 1, .5);
    for (let i = 0; i < 520; i++) drop(R() * N, R() * N, (6 + R() * 10) * k, 1 + R() * .15, .72);
    for (let i = 0; i < 84; i++) drop(R() * N, R() * N, (16 + R() * 17) * k, 1.05 + R() * .35, .72);
    const nd = new Uint8Array(N * N * 4), rd = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, l = H[y * N + (x + N - 1) % N], r = H[y * N + (x + 1) % N], u = H[((y + N - 1) % N) * N + x], d = H[((y + 1) % N) * N + x];
      let nx = (l - r) * .75, ny = (u - d) * .75; const m = 1 / Math.hypot(nx, ny, 1);
      nd[i * 4] = (nx * m * .5 + .5) * 255; nd[i * 4 + 1] = (ny * m * .5 + .5) * 255; nd[i * 4 + 2] = (m * .5 + .5) * 255; nd[i * 4 + 3] = 255;
      const ro = lerp(.34, .05, clamp(W[i] * 1.6)); rd[i * 4 + 1] = ro * 255; rd[i * 4] = clamp(H[i] / (9 * k)) * 255; rd[i * 4 + 3] = 255;
    }
    const mk = d => { const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4.8); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
    return { normal: mk(nd), rough: mk(rd) };
  }
  function makeLabel() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.direction = 'rtl';
    g.font = '900 330px Vazirmatn'; g.fillText('زمزم', 512, 520);
    g.font = '700 84px Vazirmatn'; g.fillText('نوشابهٔ گازدار', 512, 745);
    g.fillRect(150, 160, 724, 14); g.fillRect(150, 190, 724, 5); g.fillRect(150, 846, 724, 5); g.fillRect(150, 865, 724, 14);
    return canvasTex(c, false);
  }
  function makeCitrus(flesh, pith, rind) {                              // drawn once by the GPU into a texture
    const N = tier === 'high' ? 1024 : 512, t = new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, depthBuffer: false });
    const lin = h => ({ value: col(h) }), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, uniforms: { ...G, uSpin: { value: 0 }, a: lin(flesh), b: lin(pith), d: lin(rind) }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 vUv;uniform float uSpin;uniform vec3 a,b,d;${WORLD}${CITRUS} void main(){gl_FragColor=vec4(citrus((vUv-.5)*2.,.003,a,b,d),1.);}` }));
    const sc = new THREE.Scene(); q.frustumCulled = false; sc.add(q); renderer.setRenderTarget(t); renderer.render(sc, cam); renderer.setRenderTarget(null); q.material.dispose(); q.geometry.dispose(); return t.texture;
  }
  function makeCapTex() {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#e8b400'; g.fillRect(0, 0, 512, 512); g.translate(256, 256);
    g.strokeStyle = '#1d5a1a'; g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 150, 0, TAU); g.stroke();
    g.fillStyle = '#1d5a1a'; g.textAlign = 'center'; g.direction = 'rtl'; g.font = '900 112px Vazirmatn'; g.fillText('زمزم', 0, 28);
    return canvasTex(c);
  }

  /* ------------------------------------------------------------ environment */
  const pm = new THREE.PMREMGenerator(renderer);
  const room = new M.env.RoomEnvironment();
  room.traverse(o => { if (o.isPointLight) o.intensity *= .10; if (o.isMesh && o.material.emissive && o.material.emissiveIntensity) o.material.emissiveIntensity *= .12; });
  const strip = (c, i, w, h, p) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.copy(p); m.lookAt(0, 0, 0); room.add(m); };
  strip('#ffb066', 26, 1.5, 7, V3(-4.6, 2, 1.8));         // tungsten key
  strip('#ffb066', 9, .35, 7, V3(-3.2, 2, 4));
  strip('#b9d2ff', 5, .7, 6, V3(4.7, 1.5, -.6));          // faint cool rim
  scene.environment = pm.fromScene(room, .015).texture;
  scene.environmentIntensity = .62;
  const key = new THREE.DirectionalLight(0xffb478, 2.3); key.position.set(-4, 3.4, 2.2); scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0xa9c4ff, .7); rim.position.set(4, 2, -3); scene.add(rim, rim.target);
  scene.add(new THREE.AmbientLight(0xffd9b0, .18));

  /* ----------------------------------------------------------------- bottle */
  const H = 2.4;
  const GENERIC = { R: .315, waist: .06, sh0: 1.12, sh1: 1.82, neck: .108, lip: .100, H };
  // radius against height, read off the silhouette in the supplied photo
  const LEMON = { H, table: [[0, .248], [.018, .264], [.045, .274], [.09, .2795], [.2, .2825], [.4, .284], [1.0, .284], [1.12, .2825], [1.19, .279], [1.25, .273], [1.30, .265], [1.35, .2535], [1.40, .238], [1.45, .2175], [1.50, .1965], [1.55, .1805], [1.60, .171], [1.68, .1645], [1.85, .1545], [2.0, .1455], [2.10, .1385], [2.17, .1325], [2.225, .1290], [2.29, .1225], [2.32, .1155], [2.385, .1130], [2.40, .1060]] };
  function radius(y, o) {
    if (o.table) {
      const T = o.table, m = i => i <= 0 || i >= T.length - 1 ? 0 : (T[i + 1][1] - T[i - 1][1]) / (T[i + 1][0] - T[i - 1][0]);
      let i = 0; while (i < T.length - 2 && y > T[i + 1][0]) i++;
      const a = T[i], b = T[i + 1], q = b[0] - a[0], t = clamp((y - a[0]) / q), t2 = t * t, t3 = t2 * t;
      let r = (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * q * m(i) + (3 * t2 - 2 * t3) * b[1] + (t3 - t2) * q * m(i + 1);
      return r + .0125 * Math.exp(-(((y - 2.262) / .019) ** 2)) + .004 * smooth(2.312, 2.326, y);
    }
    const s = y / o.H * H;                                 // normalised height
    if (s < .06) return o.R * (.80 + .20 * Math.sqrt(1 - (1 - s / .06) ** 2));
    let r;
    if (s < o.sh0) r = o.R * (1 - o.waist * Math.sin(Math.PI * (s - .06) / (o.sh0 - .06)) ** 2);
    else if (s < o.sh1) { const t = (s - o.sh0) / (o.sh1 - o.sh0), k = t * t * t * (t * (t * 6 - 15) + 10); r = lerp(o.R, o.neck, lerp(k, t * t * (3 - 2 * t), .5)); }
    else r = lerp(o.neck, o.lip, clamp((s - o.sh1) / (2.16 - o.sh1)));
    r += .008 * Math.exp(-(((s - o.sh0 + .03) / .014) ** 2)) + .007 * Math.exp(-(((s - .2) / .014) ** 2));
    if (s > 2.1) r += .017 * Math.exp(-(((s - 2.215) / .024) ** 2)) + .020 * smooth(2.29, 2.312, s) * (1 - .55 * smooth(2.375, 2.4, s));
    return r;
  }
  function bottleGeo(o, seg) {
    const pts = [new THREE.Vector2(.0001, .055), new THREE.Vector2((o.R || .284) * .5, .035), new THREE.Vector2((o.R || .284) * .74, .004)];
    const n = seg > 60 ? 170 : 84;
    for (let i = 0; i <= n; i++) { const y = i / n * o.H; pts.push(new THREE.Vector2(Math.max(.001, radius(y, o)), y)); }
    pts.push(new THREE.Vector2(radius(o.H, o) - .022, o.H + .004), new THREE.Vector2(radius(o.H, o) - .034, o.H - .03));
    const g = new THREE.LatheGeometry(pts, seg); g.rotateY(Math.PI);
    const uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setY(i, p.getY(i) / H);
    return g;
  }

  const glassUniforms = () => ({ uFill: { value: 1.98 }, uLabel: { value: labelTex }, uLabOn: { value: 1 }, uOwn: { value: 0 }, uOwnC: { value: new THREE.Color() }, uOwnD: { value: 2 }, uWet: { value: 1 }, uInk: { value: new THREE.Color(.80, .71, .56) }, uArt: { value: 0 }, uPrint: { value: printTex }, uNeck: { value: neckTex }, uTint: { value: new THREE.Color(1, 1, 1) }, uClip: { value: 0 } });
  const lemonUniforms = () => { const U = glassUniforms(); U.uArt.value = 1; U.uFill.value = 2.01; U.uTint.value.setRGB(.30, .76, .17); return U; };
  function glassMat(high, inst = false, U = glassUniforms()) {
    const m = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 1, metalness: 0, ior: 1.5, specularIntensity: 1, envMapIntensity: 1,
      normalMap: drops.normal, roughnessMap: drops.rough, normalScale: new THREE.Vector2(.72, .72),
      transparent: !high,
    });
    if (high) { m.transmission = 1; m.thickness = .6; m.attenuationColor = col('#3A140C'); m.attenuationDistance = .2; }
    m.userData.U = U;
    m.customProgramCacheKey = () => `glass${high}${inst}`;
    m.onBeforeCompile = sh => {
      use(sh, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP2; varying vec3 vWN; varying vec2 vRU; varying float vLY; varying float vR; varying vec3 vLP;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          mat4 zIM=mat4(1.);
          #ifdef USE_INSTANCING
            zIM=instanceMatrix;
          #endif
          mat4 zMM=modelMatrix*zIM; vWP2=(zMM*vec4(position,1.)).xyz; vWN=normalize(mat3(zMM)*normal); vRU=uv; vLY=position.y; vLP=position; vR=length(position.xz)*length(zMM[0].xyz);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWP2; varying vec3 vWN; varying vec2 vRU; varying float vLY; varying float vR; varying vec3 vLP;
          uniform float uArt,uClip; uniform sampler2D uPrint,uNeck; uniform vec3 uTint; vec3 gArt=vec3(0.);
          uniform float uFill,uLabOn,uOwn,uOwnD,uWet; uniform vec3 uOwnC,uInk; uniform sampler2D uLabel; float gLab=0.; float gA=1.;
          ${WORLD}`)
        .replace('#include <map_fragment>', `
          if(uClip!=0.){ float up=step(uLevel,gl_FragCoord.y/uResY); if(uClip>0.?up<.5:up>.5) discard; }
          if(uArt>.5){ if(vLP.z>0.){ vec2 a=vec2(vLP.x/.4813+.5,(vLP.y-.3676)/.8222), b=vec2((vLP.x-.012)/.196+.5,(vLP.y-1.80)/.0703); vec4 q=vec4(0.); if(all(greaterThan(a,vec2(0.)))&&all(lessThan(a,vec2(1.)))) q=texture2D(uPrint,a); else if(all(greaterThan(b,vec2(0.)))&&all(lessThan(b,vec2(1.)))) q=texture2D(uNeck,b); gLab=q.a; gArt=q.rgb; } }
          else { vec2 l=(vRU-vec2(.5,.262))/vec2(.40,.262)+.5; if(uLabOn>.5&&l.x>0.&&l.x<1.&&l.y>0.&&l.y<1.) gLab=texture2D(uLabel,l).r; }
          diffuseColor.rgb=vec3(0.);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor=mix(.06,roughnessFactor,uWet); roughnessFactor=mix(roughnessFactor,.38,gLab*.7);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          normal=normalize(mix(normal,nonPerturbedNormal,gLab*.85));`)
        .replace('#include <transmission_fragment>', `
          vec3 V=normalize(vWP2-cameraPosition), N=inverseTransformDirection(normal,viewMatrix), N0=normalize(vWN);
          if(dot(N0,V)>0.) N0=-N0;
          float face=max(dot(N0,-V),0.);
          float below=step(gl_FragCoord.y/uResY,uLevel);
          vec3 liq=mix(mix(uLiqA,uLiqB,below),uOwnC,uOwn); float dens=mix(mix(uDens.x,uDens.y,below),uOwnD,uOwn), cloud=mix(uCloud.x,uCloud.y,below)*(1.-uOwn);
          vec3 r1=refract(V,normalize(mix(N0,N,.85)),1./1.36); float ch=2.*vR*max(dot(r1,-N0),0.);
          vec3 ne=normalize(N0*vR+r1*ch); vec3 r2=refract(r1,-ne,1.36); if(dot(r2,r2)<.01) r2=reflect(r1,-ne);
          float fill=smoothstep(uFill+.004,uFill-.004,vLY)*smoothstep(.02,.05,vLY);
          float inLiq=fill*smoothstep(.10,.30,face);
          float path=ch/.63;
          vec3 T=pow(liq,vec3(path*dens));
          vec3 clear=mix(vec3(.50,.62,.52),vec3(.90,.95,.90),smoothstep(0.,.55,face)); clear*=pow(uTint,vec3(1.+1.1*(1.-face)));
          vec3 lampD=normalize(uLamp-vWP2); if(uStudio>.5) lampD=normalize(vec3(-.8,.6,.35));
          float wrap=clamp(dot(N0,lampD)*.5+.55,0.,1.);
          vec3 back=world(vWP2+r1*ch,r2,.10,below);
          #ifdef USE_TRANSMISSION
            material.transmission=transmission; material.ior=ior;
            vec4 tr=getIBLVolumeRefraction(N,-V,material.roughness,vec3(1.),material.specularColor,material.specularF90,vWP2,modelMatrix,viewMatrix,projectionMatrix,0.,ior,ch*.9,vec3(1.),1e5);
            back=mix(tr.rgb,back,.38*inLiq);
          #endif
          back=mix(back,vec3(dot(back,vec3(.42,.42,.16))),mix(.55,.25,uStudio)*uArt)*(1.+.75*uArt*(1.-uStudio)); vec3 lampRim=uLampC*pow(1.-face,2.2)*max(dot(N0,lampD)+.35,0.);
          vec3 inside=back*T*mix(vec3(1.25),vec3(.62,1.30,.42),uArt)+liq*cloud*(wrap*wrap*1.15+.05)*mix(uLampC*2.2,vec3(1.35),uStudio);
          inside+=liq*lampRim*(1.-uStudio*.6)*.55; float sg=uArt*uStudio; inside*=mix(1.,mix(.50,1.,smoothstep(.05,.62,face)),uStudio*(1.-uArt)); inside*=mix(vec3(1.),mix(vec3(.10,.30,.07),vec3(.60,.80,.42),smoothstep(.10,.95,face)),sg); clear*=mix(vec3(1.),mix(vec3(.16,.36,.10),vec3(.80,.92,.62),smoothstep(.15,.9,face)),sg);
          float men=exp(-pow((vLY-uFill)/.007,2.))*step(.06,uFill);
          vec3 refr=mix(back*clear,inside,inLiq)+men*(liq*.5+.12)*(back+.12)*smoothstep(.1,.4,face);
          { vec3 vr=normalize(cross(vec3(0.,1.,0.),-V)); float sx=dot(N0,vr); float brk=.75+.25*dot(N-N0,vr)*4.; float s1=smoothstep(.050,.020,abs(sx+.66))*.95+smoothstep(.022,.006,abs(sx+.50))*.40+smoothstep(.030,.010,abs(sx-.74))*.45; refr+=vec3(1.,1.,.88)*s1*clamp(brk,.2,1.4)*uStudio*.62*(1.-gLab*.6)*smoothstep(.05,.22,vLY); }
          vec3 ink=mix(uInk,gArt,uArt); vec3 lab=ink*(wrap*wrap*mix(mix(uLampC,vec3(.85,.80,.72),.55)*1.15,vec3(.85),uStudio)+mix(vec3(.40,.36,.30),vec3(.34),uStudio)); lab*=1.+.42*uArt; totalDiffuse=mix(refr,lab,gLab*.97); totalSpecular*=1.-gLab*.72;
          #ifndef USE_TRANSMISSION
            float fr=pow(1.-face,2.);
            gA=mix(clamp(.30+fr*.8+gLab,0.,1.),1.,max(inLiq,smoothstep(.06,.0,vLY)));
          #endif`)
        .replace('#include <opaque_fragment>', `
          #ifdef USE_TRANSMISSION
            diffuseColor.a=1.;
          #else
            diffuseColor.a=clamp(gA+dot(totalSpecular,vec3(.33)),0.,1.);
          #endif
          gl_FragColor=vec4(outgoingLight,diffuseColor.a);`);
    };
    return m;
  }

  /* -------------------------------------------------------------------- cap */
  function capGeo() {
    const S = 21 * 8, rows = [[0, .0605, 0], [.05, .0602, 0], [.094, .0590, 0], [.108, .0565, 0], [.118, .0500, .04], [.1235, .0400, .16], [.127, .0260, .42], [.1315, .0100, .78], [.1385, -.0060, 1], [.1450, -.0180, 1.05], [.1462, -.0215, 1.05]];
    const pos = [], uv = [], idx = [];
    rows.forEach(([r, y, c]) => { for (let j = 0; j <= S; j++) { const a = j / S * TAU, w = Math.cos(a * 21), rr = r + c * .0050 * (w > 0 ? Math.pow(w, .7) : -Math.pow(-w, 1.4)); const x = Math.sin(a) * rr, z = Math.cos(a) * rr; pos.push(x, y, z); uv.push(.5 + x / .27, .5 - z / .27); } });
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const n = g.attributes.normal; rows.forEach((_, i) => { const a = i * (S + 1), b = a + S; const v = V3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); });
    return g;
  }
  const uBend = { value: 0 };
  function capMat(orange, bend) {
    const m = new THREE.MeshPhysicalMaterial({
      color: orange ? 0xffffff : 0xcfcdc8, map: orange ? capTex : null, metalness: orange ? .30 : 1, roughness: orange ? .36 : .30, side: THREE.DoubleSide,
      clearcoat: orange ? .7 : 0, clearcoatRoughness: .16, anisotropy: orange ? .5 : .8, anisotropyRotation: Math.PI / 2, envMapIntensity: orange ? .85 : 1.3,
    });
    if (bend) m.onBeforeCompile = sh => {
      sh.uniforms.uBend = uBend;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uBend;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float bt=clamp((transformed.x+.10)/.26,0.,1.); transformed.y+=uBend*.085*bt*bt; transformed.x-=uBend*.018*bt; transformed.y-=uBend*.02*(1.-bt)*step(.0,-transformed.x);`);
    };
    return m;
  }

  /* ----------------------------------------------------------------- places */
  const X = { hero: 0, since: -8, buy: -25, crate: -33, foot: -41 }, GAP = weak ? 1.62 : 2.05;
  const bar = new THREE.Group(), studio = new THREE.Group(); scene.add(bar, studio);

  // wall and table are camera-following planes with world-space shading
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(26, 10), new THREE.ShaderMaterial({
    uniforms: { ...G, uSoft: { value: .02 } },
    vertexShader: 'varying vec3 vP;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `varying vec3 vP;uniform float uSoft;${WORLD}
      void main(){ vec3 rd=normalize(vP-cameraPosition); vec3 c=wallRad(vP.xy,rd,uSoft); c*=mix(.35,1.,smoothstep(-.02,.5,vP.y)); gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }));
  wall.position.set(0, 4.9, WALL_Z); bar.add(wall);

  const table = new THREE.Mesh(new THREE.PlaneGeometry(26, 9), new THREE.ShaderMaterial({
    uniforms: G,
    vertexShader: 'varying vec3 vP;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `varying vec3 vP;${WORLD}
      float rad(float h){ return h<1.12?.31:mix(.31,.12,smoothstep(1.12,1.82,h)); }
      vec2 near(vec2 q){ float i=clamp(floor((q.x-uBot.x)/-uBot.y+.5),0.,uBot.z-1.); return vec2(uBot.x-i*uBot.y,0.); }
      void main(){
        vec2 p=vP.xz; vec3 V=normalize(vP-cameraPosition);
        float br=vnoise(vec2(p.x*1.3,p.y*260.))*.4+vnoise(vec2(p.x*5.,p.y*640.))*.6-.5; float sm=vnoise(p*1.1);
        vec3 n=normalize(vec3((sm-.5)*.006,1.,br*.060));
        vec3 L=uLamp-vP; float d2=dot(L,L); vec3 l=L/sqrt(d2); float E=l.y/(d2+.2)*uLampI;
        vec3 R=reflect(V,n); float F=.42+.58*pow(1.-max(-V.y,0.),4.);
        vec3 refl=world(vP+vec3(0,.001,0),R,.34,0.);
        // brushed highlight, stretched across the grain
        vec3 h=normalize(l-V); float hs=exp(-(h.x*h.x*70.+h.z*h.z*7.)/(h.y*h.y))*.55/(d2*.35+.5);
        vec3 warm=mix(uLampC,vec3(.60,.59,.60),.72);                          // steel keeps some of its own grey
        vec3 c=vec3(.40,.41,.43)*(warm*E*.30+.006)*(1.+br*.22)+mix(refl,vec3(dot(refl,vec3(.4,.4,.2))),.68)*F*vec3(.74,.75,.79)+vec3(.0075,.0085,.0105)*(1.+br*.4)+warm*hs*(.85+br*.8);
        vec2 b=near(p), q=p-b; float len=length(q);
        vec2 ld=normalize(b-uLamp.xz); float al=dot(q,ld), ac=dot(q,vec2(-ld.y,ld.x)); float wd=.30+al*.10;
        float on=uBot.w;
        float sh=smoothstep(wd*1.25,wd*.7,abs(ac))*smoothstep(-.05,.2,al)*exp(-max(al-.3,0.)*.75);
        float ao=exp(-max(len-.27,0.)*7.5);
        c*=1.-on*.80*sh; c*=1.-on*.86*ao;
        // light that went through the drink lands inside the shadow
        float ca=exp(-pow(ac/(.055+al*.06),2.))*smoothstep(.28,.55,al)*exp(-max(al-.4,0.)*1.5); ca*=.7+.6*vnoise(vec2(ac*26.,al*7.));
        vec3 glow=uTab*1.9+vec3(.09,.05,.0); c+=on*glow*uLampC*ca*1.15;
        // bottle mirrored in the steel
        vec2 rh=normalize(R.xz+1e-5); vec2 b2=near(p+rh*max(dot(b-p,rh),0.)); vec2 bq=b2-p; float t=dot(bq,rh); float ds=abs(dot(bq,vec2(-rh.y,rh.x)));
        if(t>0.){ float hh=t*R.y/max(length(R.xz),1e-3); float bl=.02+hh*.11; float r=rad(hh); float m=smoothstep(r+bl,r-bl,ds)*smoothstep(2.5,1.9,hh);
          float ed=smoothstep(r-.12,r,ds); vec3 bc=uTab*(.16+.34*ed)*mix(uLampC,vec3(.8),.4)*smoothstep(-.02,.10,hh)+uLampC*exp(-pow((dot(bq,vec2(-rh.y,rh.x))-r*.72)/(.03+hh*.05),2.))*.35;
          c=mix(c,bc*F+c*.12,m*on*.86*exp(-hh*.32)); }
        c*=smoothstep(4.6,1.,length(p-vec2(uLamp.x+2.,0.)))*.75+.25;
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  table.rotation.x = -Math.PI / 2; table.position.set(0, 0, 2.2); bar.add(table);

  /* ---- the hero bottle: used in the bar, in the flavours and at the end */
  const INK_L = new THREE.Color(.80, .71, .56), INK_D = new THREE.Color(.045, .012, .006);
  const seg = tier === 'high' ? 128 : 64;
  const lemonGeo = bottleGeo(LEMON, seg);
  const heroU = lemonUniforms(), genU = glassUniforms(); let BODY = LEMON;
  const bottle = new THREE.Group();
  const glasses = [];                                                       // every mesh that can switch quality
  function glassMesh(geo, U, parent) { const m = new THREE.Mesh(geo, glassMat(tier === 'high', false, U)); m.renderOrder = 3; parent.add(m); glasses.push(m); return m; }
  const lemonB = glassMesh(lemonGeo, heroU, bottle), genB = glassMesh(bottleGeo(GENERIC, seg), genU, bottle); genB.visible = false;
  scene.add(bottle);
  const cap = new THREE.Mesh(capGeo(), capMat(true, true)); cap.position.y = H - .052; bottle.add(cap);
  tick(); await breathe();

  /* ---- water: static drops on the table, sliding drops on the glass */
  const dropMat = () => new THREE.ShaderMaterial({
    uniforms: G, transparent: true, depthWrite: false,
    vertexShader: `varying vec3 vN,vP;void main(){mat4 m=modelMatrix*instanceMatrix;vec4 w=m*vec4(position,1.);vP=w.xyz;vN=normalize(mat3(m)*(normal/vec3(dot(m[0].xyz,m[0].xyz),dot(m[1].xyz,m[1].xyz),dot(m[2].xyz,m[2].xyz))));gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `varying vec3 vN,vP;${WORLD}
      void main(){vec3 N=normalize(vN),V=normalize(vP-cameraPosition),L=normalize(uLamp-vP);if(uStudio>.5)L=normalize(vec3(-.8,.7,.5));
      float f=pow(1.-max(dot(N,-V),0.),3.); float s=pow(max(dot(reflect(V,N),L),0.),90.)*5.; float b=pow(max(dot(N,-normalize(L+V*.4)),0.),2.);
      vec3 lc=mix(uLampC,vec3(1.,.9,.75),uStudio*.7); vec3 c=lc*(b*.42+f*.22+s)+vec3(.04,.035,.03)*f; gl_FragColor=vec4(c,clamp(.10+f*.45+s+b*.22,0.,1.)*mix(1.,.55,uStudio));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const o3 = new THREE.Object3D();
  const slideN = tier === 'high' ? 36 : 20, slides = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), dropMat(), slideN);
  slides.renderOrder = 5; slides.frustumCulled = false; bottle.add(slides);
  const slideS = Array.from({ length: slideN }, (_, i) => { const r = rng(i * 91 + 13); r(); return { a: (r() - .5) * 3.0, o: r(), v: .5 + r(), s: .010 + r() * .011 }; });
  function updateSlides(t) {
    slideS.forEach((s, i) => {
      const u = (s.o + (REDUCED ? 0 : t * .016 * s.v)) % 1;
      const st = u + Math.sin(u * 40 + i) * .012;                       // stick and slip
      const y = lerp(1.95, .10, clamp(st)), r = radius(y, BODY), e = .01, sl = Math.atan2(radius(y + e, BODY) - radius(y - e, BODY), 2 * e);
      const k = s.s * smooth(0, .06, u) * (1 - smooth(.95, 1, u)), a = s.a + Math.sin(u * 14 + i * 2) * .03;
      o3.position.set(Math.sin(a) * r, y, Math.cos(a) * r); o3.rotation.set(0, a, 0, 'YXZ'); o3.rotation.x = -sl; o3.scale.set(k * .85, k * 1.35, k * .5); o3.updateMatrix(); slides.setMatrixAt(i, o3.matrix);
    }); slides.instanceMatrix.needsUpdate = true;
  }
  {
    const n = tier === 'high' ? 110 : 60, m = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 8, 0, TAU, 0, Math.PI / 2), dropMat(), n), r = rng(31);
    for (let i = 0; i < n; i++) { const a = r() * TAU, d = .36 + r() * r() * 1.5, s = .008 + r() * r() * .034; o3.position.set(Math.cos(a) * d, .001, Math.sin(a) * d * .9 + .1); o3.rotation.set(0, r() * 3, 0); o3.scale.set(s * (1 + r() * .5), s * .38, s); o3.updateMatrix(); m.setMatrixAt(i, o3.matrix); }
    m.renderOrder = 2; bar.add(m);
  }

  /* ---- foam: soft spheres that share one normal, so they read as one mass */
  const foamN = tier === 'high' ? 1100 : 620;
  const foam = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.ShaderMaterial({
    uniforms: G,
    vertexShader: `varying vec3 vN,vP,vAx;void main(){mat4 m=modelMatrix*instanceMatrix;vec4 w=m*vec4(position,1.);vP=w.xyz;vN=normalize(mat3(m)*position);vAx=(modelMatrix*vec4(0.,2.36,0.,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `varying vec3 vN,vP,vAx;${WORLD}
      void main(){vec3 vB=normalize(vP-vec3(vAx.x,min(vP.y-.02,vAx.y),vAx.z)+1e-4); vec3 N=normalize(mix(normalize(vN),vB,.72)),V=normalize(vP-cameraPosition),L=normalize(uLamp+vec3(0,1.,1.4)-vP);
      float w=clamp(dot(N,L)*.55+.5,0.,1.); float f=pow(1.-max(dot(normalize(vN),-V),0.),2.); vec3 bw=abs(vB); vec2 fp=bw.y>.62?vP.xz:(bw.x>bw.z?vP.zy:vP.xy); vec3 ce=cell(fp*96.); float mic=smoothstep(0.,.22,ce.y)*.45+.55*(1.-ce.x*.5);
      float cre=max(dot(normalize(vN),vB),0.); vec3 c=mix(mix(vec3(.20,.20,.06),vec3(.56,.48,.15),uStudio),mix(vec3(1.12,.92,.66),vec3(1.55,1.42,.98),uStudio),w*w)*(mix(.66,.84,uStudio)+mix(.42,.20,uStudio)*mic)*mix(mix(.66,.80,uStudio),1.,smoothstep(.0,.6,cre)); c+=vec3(1.,.9,.6)*f*.05;
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }), foamN);
  foam.frustumCulled = false; foam.visible = false; bottle.add(foam);
  const foamS = Array.from({ length: foamN }, (_, i) => { const r = rng(i * 57 + 5); r(); const kind = i % 20 < 5 ? 0 : i % 20 < 14 ? 1 : 2, a = r() * TAU; return { kind, a: kind === 2 ? [0.4, 1.7, 2.9, 4.1, 5.4][i % 5] + (r() - .5) * .62 : a, d: Math.sqrt(r()), o: r(), s: (kind === 2 ? .010 : .0095) + r() * r() * .017, w: r() * 6 }; });
  function updateFoam(f, t) {
    foam.visible = f > .001 && bottle.visible; if (!foam.visible) return;
    foamS.forEach((s, i) => {
      const j = REDUCED ? 0 : Math.sin(t * 2.3 + s.w) * .003, fill = heroU.uFill.value; let k = 1, x, y, z;
      const col1 = clamp(f / .30), dome = clamp((f - .24) / .5), drip = clamp((f - .40) / .6);
      if (s.kind === 0) {                                             // fills the neck from the liquid up
        y = fill + s.o * (2.40 - fill) * col1; const r = Math.max(0, radius(Math.min(y, 2.38), LEMON) - .016 - s.s * .7) * s.d; x = Math.sin(s.a) * r; z = Math.cos(s.a) * r; k = smooth(0, .12, col1);
      } else if (s.kind === 1) {                                      // the crown that swells over the lip
        const e = 1 - (1 - dome) ** 2, ph = i === 5 ? 0 : s.d * 2.0, R1 = (.098 + e * .086) * (1 + .09 * Math.sin(s.a * 2 + 1) * e + .07 * Math.sin(s.a * 5 + ph * 4) * e); x = Math.sin(s.a) * Math.sin(ph) * R1; z = Math.cos(s.a) * Math.sin(ph) * R1; y = 2.385 + e * .055 + Math.cos(ph) * (R1 * .92) * e; k = smooth(0, .25, dome) * lerp(.8, 1.2, e); if (i === 5) { y = 2.385 + e * .055; k = (.094 + e * .078) / s.s * smooth(0, .1, dome); }
      } else {                                                        // rivulets that cling to the glass
        const len = drip * lerp(.35, 1.0, (Math.round(s.a * 1.2) * .37) % 1), yy = 2.40 - s.o * len; const r = yy > 2.33 ? .132 : radius(yy, LEMON) + s.s * .15; x = Math.sin(s.a) * r; z = Math.cos(s.a) * r; y = yy; k = smooth(0, .1, drip) * lerp(1.1, .62, s.o) * (s.o * len < drip ? 1 : 0);
      }
      y += j;
      const sz = s.s * Math.max(k, 0) * (1 + (REDUCED ? 0 : Math.sin(t * 3 + s.w * 3) * .05));
      o3.position.set(x, y, z); o3.rotation.set(0, 0, 0); o3.scale.setScalar(Math.max(sz, 1e-5)); o3.updateMatrix(); foam.setMatrixAt(i, o3.matrix);
    }); foam.instanceMatrix.needsUpdate = true;
  }

  /* ---- fizz inside the glass, only seen through real transmission */
  const fizzN = 90, fizz = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: col('#e8ff9a').multiplyScalar(1.3) }), fizzN);
  fizz.frustumCulled = false; bottle.add(fizz);
  const fizzS = Array.from({ length: fizzN }, (_, i) => { const r = rng(i * 37 + 3); r(); return { a: r() * TAU, d: .75 + r() * .2, o: r(), v: .5 + r(), s: .0022 + r() * .004 }; });
  function updateFizz(t, boost) {
    const top = heroU.uFill.value; fizz.visible = tier === 'high' && top > .4; if (!fizz.visible) return;
    fizzS.forEach((s, i) => { const y = .1 + ((s.o + (REDUCED ? 0 : t * .07 * s.v * (1 + boost))) % 1) * (top - .1), r = (radius(y, BODY) - .03) * s.d; o3.position.set(Math.sin(s.a) * r, y, Math.cos(s.a) * r); o3.rotation.set(0, 0, 0); o3.scale.setScalar(s.s * (1 + boost)); o3.updateMatrix(); fizz.setMatrixAt(i, o3.matrix); });
    fizz.instanceMatrix.needsUpdate = true;
  }

  /* ---- timeline bottles: generic variations of one silhouette */
  const VARS = [
    { R: .30, waist: 0, sh0: 1.30, sh1: 1.66, neck: .125, lip: .112, H: 2.12 },
    { R: .295, waist: .02, sh0: 1.06, sh1: 1.90, neck: .118, lip: .110, H: 2.26 },
    { R: .315, waist: .11, sh0: 1.10, sh1: 1.80, neck: .122, lip: .112, H: 2.34 },
    { ...GENERIC },
    { R: .33, waist: .03, sh0: 1.38, sh1: 1.86, neck: .128, lip: .114, H: 2.20 },
    { R: .30, waist: .08, sh0: .96, sh1: 1.88, neck: .116, lip: .110, H: 2.44 },
    { R: .27, waist: 0, sh0: 1.44, sh1: 1.94, neck: .118, lip: .110, H: 2.50 },
  ];
  const TL_LIQ = [[.36, .115, .028, 3.4], [.36, .115, .028, 3.4], [.62, .20, .03, 2.0], [1, .34, .03, 1.5], [.78, .02, .035, 1.7], [.36, .115, .028, 2.6], [.93, .84, .20, 1.1]];
  const row = new THREE.Group(); bar.add(row);
  const capStatic = capMat(true, false), capChrome = capMat(false, false), CG = cap.geometry;
  VARS.forEach((v, i) => {
    const U = glassUniforms(); U.uOwn.value = 1; U.uOwnC.value.setRGB(...TL_LIQ[i].slice(0, 3), THREE.LinearSRGBColorSpace); U.uOwnD.value = TL_LIQ[i][3]; U.uFill.value = v.H * .82; U.uWet.value = .35; U.uLabOn.value = i > 0 ? 1 : 0;
    const g = new THREE.Group(); g.position.x = X.since - i * GAP; g.rotation.y = (i % 3 - 1) * .16; row.add(g);
    glassMesh(bottleGeo(v, tier === 'high' ? 96 : 48), U, g);
    const c = new THREE.Mesh(CG, i % 2 ? capChrome : capStatic); c.position.y = v.H - .052; g.add(c);
  });
  tick(); await breathe();

  /* ---- soft contact shadows for everything that is not a bottle */
  const shTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 6, 64, 64, 62); r.addColorStop(0, 'rgba(8,2,1,.92)'); r.addColorStop(.45, 'rgba(8,2,1,.62)'); r.addColorStop(1, 'rgba(8,2,1,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return canvasTex(c); })();
  const shadow = (w, d, parent, x = 0, z = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, .002, z); m.renderOrder = 1; parent.add(m); return m; };

  /* ---- caps scattered on the steel: one per place to buy */
  const capsG = new THREE.Group(); capsG.position.x = X.buy; bar.add(capsG);
  const spots = [[-.42, -.34, 1.0, .3], [.30, -.44, 1, -.5], [-.12, .10, 1, .15], [.50, .22, 1, .7], [-.72, .22, 0, 0], [.02, .56, 0, 0], [-.42, .62, 0, 0], [.76, -.12, 0, 0]];
  const caps = spots.map(([x, z, o, r], i) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); capsG.add(g);
    const s = shadow(.5, .46, g, .05, .015); const m = new THREE.Mesh(CG, o ? capStatic : capChrome); m.position.y = .045; m.rotation.y = r; m.scale.setScalar(1.12);
    if (i === 6) { m.rotation.x = Math.PI; m.position.y = .07; }
    g.add(m); return { m, s, base: m.position.y, rx: m.rotation.x };
  });
  const liftCap = (i, on) => { const c = caps[i]; if (!c) return; gsap.killTweensOf([c.m.position, c.m.rotation, c.s.scale]); gsap.to(c.m.position, { y: c.base + (on ? .30 : 0), duration: on ? .7 : .6, ease: on ? 'back.out(2.4)' : 'bounce.out' }); gsap.to(c.m.rotation, { x: c.rx + (on ? -.32 : 0), z: on ? .18 : 0, duration: .8, ease: 'expo.out' }); gsap.to(c.s.scale, { x: on ? 1.5 : 1, y: on ? 1.5 : 1, duration: .6, ease: 'expo.out' }); };

  /* ---- returnable crate */
  const crateG = new THREE.Group(); crateG.position.set(X.crate, 0, -.1); crateG.rotation.y = -.42; bar.add(crateG);
  const crateMat = new THREE.MeshPhysicalMaterial({ color: 0xc79208, roughness: .5, clearcoat: .18, clearcoatRoughness: .45, envMapIntensity: .7 });
  const crateU = lemonUniforms(); crateU.uOwn.value = 1; crateU.uOwnC.value.copy(HERO.liqC); crateU.uOwnD.value = 1.35; crateU.uWet.value = .3;
  {
    const parts = [], box = (w, h, d, x, y, z) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); parts.push(b); };
    const W = 2.86, D = 2.16, T = .06, P = .70;
    box(W, .06, D, 0, .05, 0);
    for (const s of [-1, 1]) {
      const z = s * (D / 2 - T / 2), x = s * (W / 2 - T / 2);
      box(W, .34, T, 0, .23, z); box(W, .12, T * 1.5, 0, .98, z); box(W, .05, T * 1.2, 0, .52, z);
      box(T, .34, D, x, .23, 0); box(T * 1.5, .12, D, x, .98, 0); box(T * 1.2, .05, D, x, .52, 0);
      for (let i = 0; i <= 8; i++) box(i % 4 ? .07 : .15, .62, T * 1.1, -W / 2 + .075 + i * (W - .15) / 8, .68, z);
      for (let i = 0; i <= 6; i++) box(T * 1.1, .62, i % 3 ? .07 : .15, x, .68, -D / 2 + .075 + i * (D - .15) / 6);
    }
    for (let i = 1; i < 4; i++) box(.03, .5, D - .1, -W / 2 + i * W / 4, .32, 0);
    for (let i = 1; i < 3; i++) box(W - .1, .5, .03, 0, .32, -D / 2 + i * D / 3);
    crateG.add(new THREE.Mesh(M.bgu.mergeGeometries(parts), crateMat)); shadow(4.6, 3.9, crateG, .25, .1); shadow(3.4, 2.7, crateG);
    const b = new THREE.InstancedMesh(bottleGeo(LEMON, 40), glassMat(false, true, crateU), 12), c = new THREE.InstancedMesh(CG, capStatic, 11); let n = 0, k = 0;
    b.renderOrder = 3; const r = rng(8);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { const x = (i - 1.5) * P * .995, z = (j - 1) * P * .995; o3.position.set(x, .09, z); o3.rotation.set(0, (r() - .5) * .9, 0); o3.scale.setScalar(.98); o3.updateMatrix(); b.setMatrixAt(n++, o3.matrix); if (n !== 8) { o3.position.y = .09 + (H - .052) * .98; o3.updateMatrix(); c.setMatrixAt(k++, o3.matrix); } }
    crateG.add(b, c);
  }

  /* ---- end scene: the empty bottle and its cap */
  const footCap = new THREE.Mesh(CG, capStatic); footCap.position.set(X.foot + .74, .085, .52); footCap.rotation.set(-1.18, .3, .2); bar.add(footCap); shadow(.42, .3, bar, X.foot + .76, .50);

  /* ------------------------------------------------ inside the drink, studio */
  const liquid = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { ...G, uAsp: { value: 1 }, uF: { value: new THREE.Color() }, uFR: { value: 0 }, uFC: { value: new THREE.Vector2(.5, .5) }, uSurf: { value: 0 }, uOver: { value: 0 }, uFoam: { value: 0 }, uVA: { value: -1 }, uCA: { value: new THREE.Vector3() }, uCB: { value: new THREE.Vector3() }, uSpin: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `varying vec2 vUv;uniform sampler2D uBack;uniform float uPre;uniform float uAsp,uFR,uSurf,uOver,uFoam,uVA,uSpin;uniform vec3 uF,uCA,uCB;uniform vec2 uFC;${WORLD}${CITRUS}
      void main(){ vec2 uv=vUv;
        if(uPre>.5){ gl_FragColor=vec4(texture2D(uBack,uv).rgb,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return; }
        vec2 s=(uv-.5)*vec2(uAsp,1.)*2.;
        float wv=(sin(s.x*4.2+uTime*1.5)*.006+sin(s.x*9.7-uTime*2.3)*.0035)*step(-.2,uLevel); float lv=uLevel+wv;
        float below=smoothstep(lv+.0012,lv-.0012,uv.y);
        vec2 fd=(uv-uFC)*vec2(uAsp,1.); float ang=atan(fd.y,fd.x); float fr=uFR*(1.+.05*sin(ang*7.+uTime*2.)+.035*sin(ang*13.-uTime*3.));
        float fl=smoothstep(fr,fr-.012,length(fd)); float edge=smoothstep(.05,0.,abs(length(fd)-fr))*step(.001,uFR)*step(uFR,2.4);
        vec3 A=mix(uBgA,uF,fl), c=mix(A,uBgB,below);
        float g=exp(-length(s-vec2(-.6*max(uAsp,.6),.75))*.85);
        if(uVA<0.){ vec3 k=below>.5?uCB:uCA; float cit=k.z*(1.-fl*(1.-below)); if(cit>.001||below>.5||uCA.z>-.5) c=backd(s,c,k.xy,clamp(cit,0.,1.)); else c*=mix(.58,1.22,g); }
        c+=A*edge*.8*(1.-below);
        // surface light seen from inside, with slow shafts
        float ray=pow(vnoise(vec2(s.x*2.6+s.y*.7+uTime*.12,uTime*.1)),2.)*exp(-(1.-uv.y)*1.7);
        float ray2=pow(vnoise(vec2(s.x*5.5+s.y*1.5-uTime*.16,3.+uTime*.07)),3.)*exp(-(1.-uv.y)*1.3); c+=(1.-below)*uSurf*(vec3(.62,.80,.10)*exp(-(1.-uv.y)*5.)*.34+vec3(.24,.50,.05)*(ray*.40+ray2*.70));
        // froth riding on the boundary
        float froth=0.; for(int i=0;i<2;i++){ float k=float(i); vec2 q=vec2(s.x*(16.+k*13.)+k*3.,(uv.y-lv)*uResY*.0+(uv.y-lv)*(34.+k*24.)); float id=floor(q.x); float r=h21(vec2(id,k+2.)); vec2 cc=vec2(fract(q.x)-.5,q.y+.12-r*.5); float d=length(cc)/(.18+r*.3); froth+=smoothstep(1.,.86,d)*(.10+.5*smoothstep(.55,1.,d)); }
        c+=froth*(uBgB*.55+.10)*step(-.2,uLevel)*step(.02,uLevel)*(1.-uOver);
        if(uFoam>.001){ vec3 fo=c; float cover=0.;                       // three sizes of bubble, big ones on top, each lit like a little sphere
          if(uFoam>.995) fo=vec3(.98,.86,.27)*mix(.78,1.12,g);
          for(int i=3;i>=0;i--){ float n=float(i); vec3 k=bub(s*(1.5+n*n*1.5+n*1.7)+vec2(n*7.3,-uTime*(.10+n*.05)),uFoam); if(k.y<(i==0?.72:i==1?.35:0.)) continue; float t=k.x;
            float m=smoothstep(1.,1.-.012/max(k.z,.05),t); float rim=smoothstep(.62,.98,t); float hi=smoothstep(.20,.07,length(gC-vec2(-.36,.40))); float lo=smoothstep(.75,.0,length(gC-vec2(.32,-.42)));
            vec3 b=mix(vec3(.84,.76,.22),vec3(1.45,1.33,.86),rim*.9+.10)*mix(.74,1.12,g)+vec3(1.,1.,.80)*lo*.20+vec3(1.4,1.35,1.1)*hi*.75;
            fo=mix(fo,mix(fo,b,i==0?.80:.92),m); }
          c=fo; }
        float a=mix(1.,1.-below,uOver); if(uVA>=0.){ float d=length(s/vec2(max(uAsp,.5),1.)); float e=vnoise(s*5.+uTime)*.35; a=smoothstep(uVA*1.9,uVA*1.9-.5,d+e)*step(.001,uVA); }
        gl_FragColor=vec4(c,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  liquid.frustumCulled = false; liquid.renderOrder = -10; scene.add(liquid);
  const LU = liquid.material.uniforms;
  const veilQ = new THREE.Mesh(liquid.geometry, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, vertexShader: liquid.material.vertexShader, fragmentShader: liquid.material.fragmentShader }));
  const VU = veilQ.material.uniforms = { ...LU, uPre: { value: 0 }, uBack: { value: null }, uFoam: { value: 1 }, uVA: { value: 0 }, uFR: { value: 0 }, uSurf: { value: 0 }, uOver: { value: 0 } }; veilQ.frustumCulled = false; veilQ.renderOrder = 60; veilQ.visible = false; scene.add(veilQ);

  const bubVert = /* glsl */`attribute vec4 aS;uniform float uT,uRise,uFwd,uW,uK;varying vec3 vN,vV;varying float vA;
    void main(){ float D=11.; vec3 p; float sp=.35+aS.w*.9;
      p.z=mod(aS.z*D+uFwd*(.7+aS.w*.6),D)-7.; float wd=mix(uW*2.2,uW*.7,smoothstep(-7.,4.,p.z));
      p.x=(aS.x-.5)*wd+sin(uT*(.8+aS.w)+aS.z*40.)*.05; p.y=mod(aS.y*8.+uT*sp*.55+uRise*(.6+aS.w),8.)-4.;
      float s=mix(.014,.13,pow(aS.w,3.2))*(.9+.1*sin(uT*3.+aS.x*20.))*uK*smoothstep(4.,3.0,p.z)*smoothstep(-7.,-5.6,p.z);
      vec4 w=modelMatrix*vec4(position*s*vec3(1.,.96+.06*sin(uT*4.+aS.y*9.),1.)+p,1.); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(w.xyz-cameraPosition); vA=smoothstep(-7.,-2.,p.z); gl_Position=projectionMatrix*viewMatrix*w; }`;
  const bubN = tier === 'high' ? 700 : 300;
  const bub = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uT: G.uTime, uRise: { value: 0 }, uFwd: { value: 0 }, uW: { value: 5 }, uK: { value: 1 }, uDark: { value: 0 }, uAl: { value: 1 } },
    vertexShader: bubVert,
    fragmentShader: `varying vec3 vN,vV;varying float vA;uniform float uDark,uAl;
      void main(){vec3 N=normalize(vN);float nv=max(dot(N,-vV),0.);float f=pow(1.-nv,2.4);vec3 L=normalize(vec3(-.6,.65,.45));
      float s=pow(max(dot(reflect(vV,N),L),0.),50.);float b=pow(max(dot(N,-L),0.),3.)*nv;
      vec3 lc=vec3(1.,.80,.58)*1.5;vec3 c=lc*(f*.75+b*.55)+vec3(1.,.93,.82)*s*3.;float a=f*.85+s+b*.5+.04;
      gl_FragColor=vec4(mix(c,c+vec3(.35),uDark),clamp(a,0.,1.)*vA*uAl);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }), bubN);
  { const r = rng(1234), a = new Float32Array(bubN * 4); for (let i = 0; i < a.length; i++) a[i] = r(); bub.geometry.setAttribute('aS', new THREE.InstancedBufferAttribute(a, 4)); }
  bub.frustumCulled = false; bub.renderOrder = 6; studio.add(bub);
  const BU = bub.material.uniforms;

  /* ---- the six flavour bubbles */
  const bigGeo = new THREE.SphereGeometry(1, tier === 'high' ? 64 : 40, tier === 'high' ? 48 : 28);
  const bigs = FLAVOURS.map((f, i) => {
    const U = { uTime: G.uTime, uC: { value: f.lin }, uS: { value: i * 1.7 }, uPop: { value: 0 }, uHov: { value: 0 } };
    const m = new THREE.Mesh(bigGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: `uniform float uTime,uS,uPop,uHov;varying vec3 vN,vV,vL;void main(){vec3 p=position;float w=sin(p.y*3.+uTime*1.7+uS)*.022+sin(p.x*4.-uTime*1.3+uS)*.016;p*=1.+w*(1.+uHov*1.6)+uPop*.35;vL=position;vec4 q=modelMatrix*vec4(p,1.);vN=normalize(mat3(modelMatrix)*normal);vV=normalize(q.xyz-cameraPosition);gl_Position=projectionMatrix*viewMatrix*q;}`,
      fragmentShader: `uniform float uTime,uS,uPop,uHov;uniform vec3 uC;varying vec3 vN,vV,vL;
        float h(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);} float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);return a;}
        void main(){vec3 N=normalize(vN);float nv=max(dot(N,-vV),0.);float f=pow(1.-nv,3.);vec3 L=normalize(vec3(-.62,.62,.48));
        float sw=n3(vL*1.7+vec3(uS,uTime*.18,uTime*.1)+n3(vL*3.+uTime*.12)*1.2);
        float sh=clamp(dot(N,L)*.5+.5,0.,1.); float th=clamp(dot(N,-L)*.6+.4,0.,1.);       // light collects on the far side, as in a lens
        vec3 c=uC*(.34+.75*th*th+.35*sh)*(.80+.45*sw); c=mix(c,uC*1.35+vec3(.10,.05,.02),smoothstep(.35,1.,th)*.55*nv);
        float s=pow(max(dot(reflect(vV,N),L),0.),70.); float s2=pow(max(dot(reflect(vV,N),normalize(vec3(.7,-.5,.4))),0.),24.);
        c+=vec3(1.,.82,.60)*(f*.95)+vec3(1.,.95,.86)*s*3.2+vec3(1.,.7,.45)*s2*.28;
        float a=clamp(.94+f,0.,1.); if(uPop>0.){float d=n3(vL*5.+uS); a*=smoothstep(uPop*1.25-.12,uPop*1.25,d);}
        gl_FragColor=vec4(c,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }));
    m.renderOrder = 8; studio.add(m); return { m, U, pop: 0, f, base: V3(), r: .5, scr: { x: 0, y: 0, r: 0 } };
  });
  // droplets thrown out by a pop
  const spl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshPhysicalMaterial({ roughness: .08, clearcoat: 1 }), 44);
  spl.visible = false; spl.renderOrder = 9; spl.frustumCulled = false; studio.add(spl);
  const splS = Array.from({ length: 44 }, (_, i) => { const r = rng(i * 19 + 2); r(); const a = r() * TAU, z = r() * 2 - 1, q = Math.sqrt(1 - z * z); return { d: V3(Math.cos(a) * q, Math.sin(a) * q, z * .8), v: .6 + r() * 1.7, s: .015 + r() * .05 }; });
  const burst = { t: 1, o: V3(), r: .5 };

  /* ---- fruit, all built in code */
  const fruit = FLAVOURS.map(() => { const g = new THREE.Group(); studio.add(g); return g; });
  const floaters = [];
  const addF = (i, mesh, x, y, z, rx, ry, rz, mob) => { const g = new THREE.Group(); g.add(mesh); g.userData = { p: V3(x, y, z), mob: mob ? V3(...mob) : V3(x * .45, y, z), r: new THREE.Euler(rx, ry, rz), s: floaters.length * 1.3 }; fruit[i].add(g); floaters.push(g); return g; };
  const slice = (t, r, rind) => { const cm = new THREE.MeshPhysicalMaterial({ map: t, color: 0x6e6a62, roughness: .45, specularIntensity: .25, clearcoat: .12, clearcoatRoughness: .3, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .62, envMapIntensity: .22 }), sm = new THREE.MeshPhysicalMaterial({ color: rind, roughness: .45, clearcoat: .3 }); sm.emissive.set(rind); sm.emissiveIntensity = .22;
    const t2 = r * .055, pr = []; for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + i / 10 * Math.PI; pr.push(new THREE.Vector2(r * .965 + Math.cos(a) * r * .035, Math.sin(a) * t2)); }
    const side = new THREE.Mesh(new THREE.LatheGeometry(pr, 96), sm), f1 = new THREE.CircleGeometry(r * .967, 96); f1.rotateX(-Math.PI / 2); f1.translate(0, t2, 0); const f2 = new THREE.CircleGeometry(r * .967, 96); f2.rotateX(Math.PI / 2); f2.translate(0, -t2, 0);
    const o = new THREE.Group(); o.add(side, new THREE.Mesh(f1, cm), new THREE.Mesh(f2, cm)); return o; };
  // cola: ice
  const iceMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .10, transparent: true, opacity: .30, envMapIntensity: 2.6, clearcoat: 1, clearcoatRoughness: .05, side: THREE.DoubleSide, depthWrite: false });
  iceMat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'float ff=pow(1.-abs(dot(normal,normalize(vViewPosition))),1.6); diffuseColor.a=clamp(opacity*.22+ff*.42+dot(totalSpecular,vec3(.16)),0.,.92);\n#include <opaque_fragment>'); };
  const iceGeo = s => { const g = new THREE.BoxGeometry(s, s, s, 12, 12, 12), p = g.attributes.position, r = s * .17, v = V3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const h = s / 2 - r, c = v.clone().clampScalar(-h, h), d = v.clone().sub(c); if (d.lengthSq() > 1e-9) d.normalize().multiplyScalar(r); v.copy(c).add(d); const w = 1 + Math.sin(v.x * 9 / s + 1) * .012 + Math.sin(v.y * 7 / s) * .016; p.setXYZ(i, v.x * w, v.y * w, v.z * w); } g.computeVertexNormals(); return g; };
  const ice = (s) => new THREE.Mesh(iceGeo(s), iceMat);
  addF(1, ice(.62), 1.55, .75, -.4, .5, .6, .2, [-.62, 1.0, -.8]); addF(1, ice(.50), -1.35, -1.15, .5, .2, .9, .6, [.56, .1, .2]); addF(1, ice(.40), -0.95, 1.12, -.9, .8, .1, .4, [.62, 1.25, -1]); addF(1, ice(.34), 1.85, -.75, .5, .3, .4, .9, [-.62, -.05, .3]);
  // orange, lemon, lime wheels
  addF(2, slice(citrus.orange, .74, 0xf26a00), 2.05, 1.22, -.7, 1.15, .2, .3, [-.55, 1.12, -.9]); addF(2, slice(citrus.orange, .52, 0xf26a00), -1.86, -.92, .4, 1.35, -.2, -.5, [.62, .15, .1]); addF(2, slice(citrus.orange, .36, 0xf26a00), 0.05, 1.02, -.2, .9, .4, .8, [.62, 1.35, -.6]);
  addF(0, slice(citrus.lemon, .58, 0xe3cf2a), 2.0, 1.22, -.5, 1.2, -.3, .2, [.60, 1.15, -.9]); addF(0, slice(citrus.lemon, .46, 0xe3cf2a), -1.86, -.92, .5, 1.05, .35, .5, [-.60, .1, .2]); addF(0, slice(citrus.lemon, .32, 0xe3cf2a), -.02, .98, -.3, 1.45, .1, -.3, [-.62, 1.4, -.5]);
  // the opening: the bottle drops in and knocks these outward
  const heroF = new THREE.Group(); scene.add(heroF); const heroI = [];
  const peel = (() => { const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), r = rng(77); g.fillStyle = '#999'; g.fillRect(0, 0, N, N); for (let i = 0; i < 900; i++) { const x = r() * N, y = r() * N, q = 2 + r() * 4, d = r() > .35; for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { if (x + ox < -8 || x + ox > N + 8 || y + oy < -8 || y + oy > N + 8) continue; const w = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, q); w.addColorStop(0, d ? 'rgba(40,40,40,.55)' : 'rgba(255,255,255,.4)'); w.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = w; g.fillRect(x + ox - q, y + oy - q, q * 2, q * 2); } } const t = canvasTex(c, false); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 3); return t; })();
  const lemonM = new THREE.MeshPhysicalMaterial({ color: 0xf0c808, roughness: .40, bumpMap: peel, bumpScale: 1.6, clearcoat: .35, clearcoatRoughness: .3, emissive: 0xd9a800, emissiveIntensity: .16, envMapIntensity: .6 });
  const lemonFruit = q => { const g = new THREE.SphereGeometry(1, 72, 56), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), th = Math.acos(clamp(Math.abs(y), 0, 1)), k = .77 * (1 - .10 * Math.exp(-(((th - .42) / .16) ** 2))), e = 1.10 + (y > 0 ? .20 : .11) * Math.exp(-((th / .30) ** 2)); p.setXYZ(i, p.getX(i) * k * q, y * e * q, p.getZ(i) * k * q); } g.computeVertexNormals(); return new THREE.Mesh(g, lemonM); };
  const leafM = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .34, clearcoat: .55, clearcoatRoughness: .28, side: THREE.DoubleSide, emissive: 0x2c6a10, emissiveIntensity: .22, envMapIntensity: .8 });
  const lemonLeaf = q => { const g = new THREE.PlaneGeometry(1, 2, 16, 36), p = g.attributes.position, c = []; for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2, v = (p.getY(i) + 1) / 2, w = Math.sin(Math.pow(v, .86) * Math.PI) * .40, a = ((v * 9 - Math.abs(u) * 2.2) % 1 + 1) % 1, vein = Math.exp(-(((a - .5) / .10) ** 2)) * (1 - Math.abs(u) * .6), mid = Math.exp(-u * u * 160); p.setXYZ(i, u * w * q, (v - .5) * 2 * q, (.20 * Math.abs(u) * w - .34 * (v - .5) ** 2 * 2 + .012 * Math.sin(v * 22 + u * 2)) * q); const k = .80 + .35 * vein + mid * 1.1; c.push(.075 * k, .24 * k, .030 * k); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return new THREE.Mesh(g, leafM); };
  const addH = (m, x, y, z, rx, ry, rz) => { m.userData = { p: V3(x, y, z), r: V3(rx, ry, rz), s: heroI.length * 1.7, k: REDUCED ? 1 : 0 }; m.rotation.order = 'ZXY'; heroF.add(m); heroI.push(m); };
  addH(slice(citrus.lemon, .50, 0xe0b400), -2.02, .62, -.5, 1.18, 0, -.35); addH(slice(citrus.lemon, .40, 0xe0b400), 1.42, .92, -.7, 1.28, 0, .38); addH(slice(citrus.lemon, .30, 0xe0b400), .78, -.98, .7, 1.02, 0, .5); addH(slice(citrus.lemon, .21, 0xe0b400), -.98, .86, .3, .9, 0, .9);
  addH(lemonFruit(.33), -1.32, -.72, .35, .5, .4, 1.05); addH(lemonFruit(.27), 1.86, -.86, -.1, .3, 1.4, -.9);
  addH(lemonLeaf(.34), -1.86, -.42, .1, .5, .3, .95); addH(lemonLeaf(.27), -1.05, -1.18, .2, -.6, .5, -1.7); addH(lemonLeaf(.30), 1.72, -1.24, -.3, .5, -.5, -1.9); addH(lemonLeaf(.20), .96, .98, -.2, .7, .2, -1.0);
  addH(ice(.27), -.74, -.58, .8, .5, .7, .3); addH(ice(.22), 1.26, -.52, .3, .2, .9, .6);
  const dropsN = 64, dropsH = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 16), iceMat, dropsN); dropsH.frustumCulled = false; dropsH.renderOrder = 5; heroF.add(dropsH);
  const dropsS = Array.from({ length: dropsN }, (_, i) => { const r = rng(i * 41 + 9); r(); const a = r() * TAU, d = .42 + Math.pow(r(), .8) * 1.75; return { x: Math.cos(a) * d, y: Math.sin(a) * d * .74, z: (r() - .4) * 1.5, s: .010 + Math.pow(r(), 3) * .046, w: r() * 6, e: .8 + r() * .5 }; });
  const fall = { y: REDUCED ? 0 : 1, sp: REDUCED ? 1 : 0 };
  function updateHeroSet(p, t) {
    heroF.visible = p < .40; if (!heroF.visible) return; const out = smooth(.03, .36, p), go = 1 + out * 1.5, w = clamp(W / HH / 1.6, .7, 1.25);
    heroI.forEach(m => { const u = m.userData, q = u.p, k = u.k, b = REDUCED ? 0 : Math.sin(t * .7 + u.s) * .035; m.visible = k > .001; m.position.set(q.x * w * k * go, 1.31 + q.y * k * go + b + out * (.5 + q.z * .4), q.z * k + out * .6); m.rotation.set(u.r.x + (1 - k) * 2.2 + Math.sin(t * .35 + u.s) * .10 + out * .8, u.r.y + t * .05, u.r.z + (1 - k) * 2.6 + out * .7); m.scale.setScalar(Math.max(.001, .35 + .65 * k)); });
    dropsS.forEach((d, i) => { const k = Math.min(1.2, fall.sp * d.e + (REDUCED ? .2 : 0)); o3.position.set(d.x * w * k * go, 1.31 + d.y * k * go + Math.sin(t * .8 + d.w) * .02, d.z * k); o3.rotation.set(0, 0, 0); const sz = d.s * clamp(fall.sp * 1.4); o3.scale.set(sz, sz * (1 + .1 * Math.sin(t * 2 + d.w)), sz); o3.updateMatrix(); dropsH.setMatrixAt(i, o3.matrix); }); dropsH.instanceMatrix.needsUpdate = true;
  }
  // pomegranate seeds
  {
    const g = new THREE.SphereGeometry(1, 18, 14), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 - .34 * smooth(-.1, 1, y); p.setXYZ(i, p.getX(i) * k * .74, y, p.getZ(i) * k * .74); } g.computeVertexNormals();
    const m = new THREE.MeshPhysicalMaterial({ color: 0xd1101f, roughness: .10, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.3 });
    m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'float cf=max(dot(normal,normalize(vViewPosition)),0.); totalEmissiveRadiance+=mix(vec3(.62,.03,.05),vec3(.10,.0,.012),cf*cf)*.55+vec3(.9,.45,.3)*pow(cf,14.)*.12;'); };
    const cluster = (n, R, s, seed) => { const im = new THREE.InstancedMesh(g, m, n), r = rng(seed); for (let i = 0; i < n; i++) { const a = i * 2.39996, y = 1 - 2 * (i + .5) / n, q = Math.sqrt(1 - y * y), k = R * (.75 + r() * .9); o3.position.set(Math.cos(a) * q * k, y * k, Math.sin(a) * q * k); o3.rotation.set(r() * 6, r() * 6, r() * 6); o3.scale.setScalar(s * (.8 + r() * .45)); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); } return im; };
    addF(3, cluster(26, .42, .125, 4), -1.95, 1.18, -.5, 0, 0, 0, [-.55, 1.12, -.8]); addF(3, cluster(15, .34, .13, 9), 1.92, -.92, .3, 0, 0, 0, [.60, .12, .1]); addF(3, cluster(9, .50, .10, 21), -.08, .92, -.6, 0, 0, 0, [.58, 1.35, -.6]);
  }
  // mulberries
  {
    const n = 74, m = new THREE.MeshPhysicalMaterial({ color: 0x3c0715, roughness: .16, clearcoat: 1, clearcoatRoughness: .08, envMapIntensity: 1.5, emissive: 0x3a0412, emissiveIntensity: .5 }), g = new THREE.SphereGeometry(1, 14, 10);
    const berry = s => { const im = new THREE.InstancedMesh(g, m, n); for (let i = 0; i < n; i++) { const a = i * 2.39996, y = 1 - 2 * (i + .5) / n, q = Math.sqrt(1 - y * y) * (.92 + .1 * y); o3.position.set(Math.cos(a) * q * .62 * s, y * s, Math.sin(a) * q * .62 * s); o3.rotation.set(0, 0, 0); o3.scale.setScalar(s * .185 * (1 - .18 * Math.abs(y))); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); }
      const gr = new THREE.Group(); gr.add(im); const st = new THREE.Mesh(new THREE.CylinderGeometry(.018, .028, s * .7, 8), new THREE.MeshStandardMaterial({ color: 0x7d8f3a, roughness: .6 })); st.position.y = s * 1.22; st.rotation.z = .15; gr.add(st); return gr; };
    addF(4, berry(.46), 1.95, 1.12, -.5, .3, 0, -.5, [.58, 1.15, -.8]); addF(4, berry(.36), -1.82, -.88, .4, .2, 0, .8, [-.60, .15, .1]); addF(4, berry(.28), -.02, .98, -.5, -.4, 0, .4, [-.60, 1.35, -.6]);
  }
  // mint and lime
  {
    const leaf = s => { const g = new THREE.PlaneGeometry(1, 2, 14, 28), p = g.attributes.position, c = []; for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2, v = (p.getY(i) + 1) / 2, saw = 1 + .06 * Math.sin(v * 58), w = Math.sin(Math.pow(v, .8) * Math.PI) * .52 * saw; const vein = Math.abs(((v * 7 - Math.abs(u) * 1.6) % 1 + 1) % 1 - .5) * 2, mid = Math.exp(-u * u * 90); p.setXYZ(i, u * w * s, (v - .5) * 2 * s, (.22 * Math.abs(u) * w + .05 * vein * (1 - mid) - .30 * (v - .5) ** 2 * 2) * s); const k = .62 + .38 * vein + mid * .5; c.push(.10 * k, .34 * k, .07 * k); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .42, clearcoat: .35, clearcoatRoughness: .35, side: THREE.DoubleSide, emissive: 0x1c5a12, emissiveIntensity: .35 })); };
    const sprig = s => { const g = new THREE.Group(); for (let i = 0; i < 5; i++) { const l = leaf(s * (1 - i * .09)); const h = new THREE.Group(); l.position.y = s * .95; h.rotation.set(0, i * 2.5, 0); const k = new THREE.Group(); k.rotation.x = .95 - i * .14; k.add(l); h.add(k); g.add(h); } return g; };
    addF(5, sprig(.40), -1.95, 1.10, -.5, .7, .3, .2, [-.55, 1.12, -.8]); addF(5, slice(citrus.lime, .50, 0x4d8a2a), 1.88, -.92, .4, 1.2, -.2, -.4, [.60, .12, .1]); addF(5, slice(citrus.lime, .34, 0x4d8a2a), -.05, 1.05, -.5, 1.0, .3, .6, [.60, 1.35, -.6]); addF(5, ice(.36), -1.05, -.92, .7, .4, .5, .2, [-.62, -.05, .2]); addF(5, sprig(.24), 1.55, .22, -.8, 1.2, .1, -.6, [.70, .75, -1.2]);
  }
  tick(); await breathe();

  /* -------------------------------------------------------- post-processing */
  let composer, bloom, grainPass, rt;
  function buildComposer() {
    rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    composer = new M.comp.EffectComposer(renderer, rt);
    composer.addPass(new M.rp.RenderPass(scene, cam));
    bloom = new M.bloom.UnrealBloomPass(new THREE.Vector2(4, 4), .32, .55, 1.05); composer.addPass(bloom);
    composer.addPass(new M.out.OutputPass());
    composer.addPass(new M.smaa.SMAAPass(4, 4));
    grainPass = new M.sp.ShaderPass({
      uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uV: { value: 1 } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 vUv;uniform sampler2D tDiffuse;uniform float uT,uV;float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
        void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;float l=dot(c,vec3(.3,.6,.1));float n=h(gl_FragCoord.xy+fract(uT)*917.)-.5;c+=n*mix(.026,.050,uV)*(1.-l*.6);c*=1.-uV*.34*smoothstep(.35,.95,length(vUv-.5));gl_FragColor=vec4(c,1.);}`,
    }); composer.addPass(grainPass);
    document.body.classList.add('has-composer');
  }
  if (tier === 'high') buildComposer();
  { // grain for the light path: one small noise tile in CSS
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), d = g.createImageData(128, 128); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); $('.grain').style.backgroundImage = `url(${c.toDataURL()})`;
  }
  function toLow() {
    if (tier === 'low') return; tier = 'low'; composer = null; document.body.classList.remove('has-composer');
    glasses.forEach(m => { const U = m.material.userData.U; m.material.dispose(); m.material = glassMat(false, false, U); });
  }

  /* ---------------------------------------------------------------- layout */
  const backRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }), backScene = new THREE.Scene();
  const backQ = new THREE.Mesh(liquid.geometry, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: LU, vertexShader: liquid.material.vertexShader, fragmentShader: `varying vec2 vUv;uniform float uAsp,uSpin;uniform vec3 uCA;${WORLD}${CITRUS} void main(){ vec2 s=(vUv-.5)*vec2(uAsp,1.)*2.; gl_FragColor=vec4(backd(s,uBgA,uCA.xy,1.),1.); }` }));
  backQ.frustumCulled = false; backScene.add(backQ); LU.uBack = { value: backRT.texture }; LU.uPre = { value: 0 };
  let W = 1, HH = 1, mob = true, dprMax = 1, dpr = 1, L = {};
  const secs = [...FLAVOURS.map(f => $('#' + f.id)), $('#f-rest'), $('#since')];
  const pageY = el => el.getBoundingClientRect().top + scrollY;
  function resize() {
    W = innerWidth; HH = $('.stage').offsetHeight || innerHeight; mob = W < 768;
    dprMax = Math.min(devicePixelRatio || 1, tier === 'high' ? 1.75 : 2); if (mob) dprMax = Math.min(dprMax, 1.75); else if (tier === 'high') dprMax = Math.max(dprMax, 1.25); dpr = Math.min(dpr || dprMax, dprMax) || dprMax;
    applyDpr(); measure(); placeBigs();
  }
  function applyDpr() {
    renderer.setPixelRatio(dpr); renderer.setSize(W, HH, false); canvas.style.height = HH + 'px';
    if (composer) { const n = dpr > 1.2 ? 0 : 4; if (composer.renderTarget1.samples !== n) { composer.renderTarget1.samples = composer.renderTarget2.samples = n; composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); } composer.setPixelRatio(dpr); composer.setSize(W, HH); }
    backRT.setSize(Math.round(W * .8), Math.round(HH * .8));
    G.uResY.value = tier === 'high' && composer ? HH * dpr : HH * dpr; LU.uAsp.value = W / HH;
  }
  function measure() {
    L = { hero: [0, $('#hero').offsetHeight - HH], tops: secs.map(pageY), since: [pageY($('#since')), pageY($('#since')) + $('#since').offsetHeight - HH], buy: pageY($('#buy')), buyEnd: pageY($('#buy')) + $('#buy').offsetHeight - HH, co: pageY($('#company')), coEnd: pageY($('#company')) + $('#company').offsetHeight - HH, foot: pageY($('footer')), end: document.documentElement.scrollHeight - HH };
  }
  function placeBigs() {
    const D = [[1.55, .42, .50], [-1.62, .30, .56], [.10, .18, .62], [-.78, -.82, .46], [.98, -.72, .52], [-2.22, -.70, .34]];
    const P = [[.33, .86, .33], [-.35, .74, .35], [.02, .10, .37], [-.44, -.52, .28], [.40, -.50, .32], [-.02, -.93, .25]];
    bigs.forEach((b, i) => { const [x, y, r] = (mob ? P : D)[i]; const k = mob ? clamp(W / HH / .462, .8, 1.5) : clamp(W / HH / 1.6, .62, 1.2); b.base.set(x * k, y, mob ? 0 : (i % 3 - 1) * .3); b.r = r * Math.min(1, k * 1.04); });
  }

  /* --------------------------------------------------------- camera scripts */
  // [progress, position, target, view shift]
  const HK = m => m ? [
    [0, [.35, 1.55, 6.2], [0, 1.02, 0], 0], [.09, [.30, 1.7, 5.2], [0, 1.35, 0], 0], [.19, [.26, 2.28, 2.35], [0, 2.18, 0], 0], [.29, [.18, 2.62, 2.3], [0, 2.30, 0], 0],
    [.40, [.05, 3.5, 1.35], [0, 2.34, 0], 0], [.47, [.01, 3.35, .30], [0, 2.3, 0], 0], [.545, [0, 2.44, .03], [0, 1.6, -.02], 0], [1, [0, 2.44, .03], [0, 1.6, -.02], 0],
  ] : [
    [0, [0, 1.36, 4.95], [0, 1.25, 0], 0], [.09, [.06, 1.62, 4.2], [0, 1.46, 0], 0], [.19, [.14, 2.24, 2.15], [0, 2.18, 0], 0], [.29, [.14, 2.55, 2.05], [0, 2.28, 0], 0],
    [.40, [.06, 3.45, 1.25], [0, 2.34, 0], 0], [.47, [.02, 3.35, .30], [0, 2.3, 0], 0], [.545, [0, 2.44, .03], [0, 1.6, -.02], 0], [1, [0, 2.44, .03], [0, 1.6, -.02], 0],
  ];
  function track(keys, p) {
    let i = 0; while (i < keys.length - 2 && p > keys[i + 1][0]) i++;
    const a = keys[Math.max(0, i - 1)], b = keys[i], c = keys[i + 1], d = keys[Math.min(keys.length - 1, i + 2)], h = c[0] - b[0], t = clamp((p - b[0]) / h), t2 = t * t, t3 = t2 * t;
    const f = (w, x, y, z) => { const m1 = b === a ? 0 : (y - w) / (c[0] - a[0]) * h, m2 = c === d ? 0 : (z - x) / (d[0] - b[0]) * h; return (2 * t3 - 3 * t2 + 1) * x + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * y + (t3 - t2) * m2; };
    const g = (k, j) => f(a[k][j], b[k][j], c[k][j], d[k][j]);
    return { p: V3(g(1, 0), g(1, 1), g(1, 2)), t: V3(g(2, 0), g(2, 1), g(2, 2)), s: f(a[3], b[3], c[3], d[3]) };
  }
  const pose = (x, p, t, s = 0, sy = 0) => ({ p: V3(x + p[0], p[1], p[2]), t: V3(x + t[0], t[1], t[2]), s, sy });
  const mixPose = (a, b, k) => ({ p: a.p.clone().lerp(b.p, k), t: a.t.clone().lerp(b.t, k), s: lerp(a.s, b.s, k), sy: lerp(a.sy || 0, b.sy || 0, k) });
  function barPose(y) {                                            // everything after the flavours, keyed on scroll
    const q = clamp((y - L.since[0]) / (L.since[1] - L.since[0])), xi = X.since - lerp(-.0, VARS.length - 1, tlIndex(q) / (VARS.length - 1)) * GAP;
    const S = mob ? pose(xi, [.25, 1.62, 7.1], [0, 1.24, 0], 0, 0) : pose(xi, [.35, 1.35, 4.9], [0, 1.13, 0], .15);
    const B0 = mob ? pose(X.buy, [0, 3.7, 1.9], [0, 0, .06], 0, .20) : pose(X.buy, [0, 3.05, 1.5], [0, 0, .06], .21), B1 = mob ? pose(X.buy, [.1, 3.3, 2.1], [0, 0, .3], 0, .14) : pose(X.buy, [-.1, 2.75, 1.8], [0, 0, .06], .21);
    const C0 = mob ? pose(X.crate, [0, 3.2, 8.6], [0, 1.0, 0], 0, .16) : pose(X.crate, [.2, 2.7, 6.9], [0, 1.05, 0], .235), C1 = mob ? pose(X.crate, [.3, 2.7, 6.6], [0, 1.3, 0], 0, .10) : pose(X.crate, [-.5, 2.35, 6.6], [0, 1.18, 0], .24);
    const F = mob ? pose(X.foot, [.2, 1.6, 7.6], [.12, 1.25, 0], 0, -.09) : pose(X.foot, [.3, 1.45, 5.9], [.1, 1.30, 0], .17), F1 = mob ? pose(X.foot, [.2, 1.2, 7.4], [.12, .92, 0], 0, .16) : pose(X.foot, [.3, 1.45, 6.9], [.1, 1.25, 0], .17, .14);
    const st = [[L.since[0], S], [L.since[1], S], [L.buy - HH * .12, B0], [L.buyEnd - HH * .12, B1], [L.co + (mob ? 0 : HH * .05), C0], [L.coEnd - HH * .1, C1], [L.foot, F], [Math.max(L.end, L.foot + 2), F1]];
    let i = 0; while (i < st.length - 2 && y > st[i + 1][0]) i++;
    const t = clamp((y - st[i][0]) / Math.max(1, st[i + 1][0] - st[i][0])); return mixPose(st[i][1], st[i + 1][1], t * t * (3 - 2 * t));
  }
  // rests on every bottle, then glides to the next
  function tlIndex(q) { const n = VARS.length - 1, v = q * n * 1.02, i = Math.min(Math.floor(v), n - 1), f = clamp(v - i); return clamp(i + smooth(.22, .78, f), 0, n); }

  /* ------------------------------------------------------------- hero script */
  const st = { bend: 0, pop: 0, foam: 0, veil: 0, fwd: 0, rise: 0, surf: 0, big: 0, pull: 1 };
  const h1 = $('.hl-1'); h1.innerHTML = h1.textContent.split(' ').map(w => `<span>${w}</span>`).join(' ');
  const T = gsap.timeline({ paused: true, defaults: { ease: 'power2.inOut' } });
  T.to(st, { bend: 1, duration: .13, ease: 'power3.in' }, .075)
    .to(st, { pull: 0, duration: .05, ease: 'expo.out' }, .10)
    .to(h1, { opacity: 0, duration: .06, ease: 'expo.out' }, .10)
    .to(st, { pop: 1, duration: .19, ease: 'power2.out' }, .208)
    .fromTo('.hl-2', { opacity: 0, scale: .6 }, { opacity: 1, scale: 1, duration: .035, ease: 'back.out(3)' }, .212)
    .to('.hl-2', { opacity: 0, duration: .04, ease: 'expo.in' }, .315)
    .to(st, { foam: 1, duration: .30, ease: 'power2.out' }, .222)
    .to(st, { veil: 1, duration: .085, ease: 'power1.in' }, .415)
    .to(st, { surf: 1, duration: .02 }, .50)
    .to(st, { veil: 0, duration: .075, ease: 'power1.in' }, .546)
    .to(st, { fwd: 17, duration: .30, ease: 'expo.out' }, .53)
    .to(st, { rise: 9, duration: .44, ease: 'power2.out' }, .56)
    .to(st, { surf: .10, duration: .28 }, .64)
    .fromTo('.hl-3', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: .035, ease: 'expo.out' }, .60)
    .to('.hl-3', { opacity: 0, y: -30, duration: .04, ease: 'expo.in' }, .705)
    .to(st, { big: 1, duration: .20, ease: 'none' }, .70)
    .fromTo('.hl-4', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: .05, ease: 'expo.out' }, .86)
    .to({}, { duration: .001 }, .999);
  const SWAP = .545;                                              // the cut hidden inside the foam

  /* --------------------------------------------------------------- bubbles UI */
  const bubBox = $('.bubbles'), bubBtns = $$('.bubbles button'), go = $('.go'), live = $('#live'), root = document.documentElement;
  let chosen = -1;
  const flood = { r: 0 };
  function popBubble(i) {
    const b = bigs[i]; if (b.pop) return;
    snd('pop');
    bubBtns[i].classList.add('popped'); b.pop = 1;
    gsap.to(b.U.uPop, { value: 1, duration: .55, ease: 'expo.out' });
    burst.o.copy(b.m.position); burst.r = b.r; spl.material.color.copy(b.f.lin); spl.material.color.multiplyScalar(.9); burst.t = 0; gsap.to(burst, { t: 1, duration: 1.1, ease: 'expo.out' });
    if (chosen >= 0 && chosen !== i) { G.uBgA.value.copy(LU.uF.value); regrow(chosen); }
    LU.uF.value.copy(b.f.lin); LU.uFC.value.set(b.scr.x / W, 1 - b.scr.y / HH); flood.r = 0.001; gsap.killTweensOf(flood); gsap.to(flood, { r: 2.6, duration: REDUCED ? .01 : 1.25, ease: 'power3.out' });
    heroBase = chosen >= 0 ? FLAVOURS[chosen] : HERO; chosen = i;
    root.style.setProperty('--flood', b.f.dark ? '#f3ead8' : b.f.bg);
    go.hidden = false; go.href = '#' + b.f.id; go.textContent = `برو سراغ ${b.f.name}`; gsap.fromTo(go, { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: .7, ease: 'back.out(1.8)', delay: .12 });
    live.textContent = `${b.f.name} ترکید و رنگش صفحه را گرفت.`;
    setInk();
  }
  let heroBase = HERO;
  function regrow(i) { const b = bigs[i]; b.pop = 0; bubBtns[i].classList.remove('popped'); gsap.killTweensOf(b.U.uPop); b.U.uPop.value = 0; b.grow = 0; gsap.to(b, { grow: 1, duration: 1.1, ease: 'elastic.out(1,.55)' }); }
  bigs.forEach(b => b.grow = 1);
  bubBtns.forEach((el, i) => {
    el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') popBubble(i); });
    el.addEventListener('click', () => popBubble(i));
    const hov = v => gsap.to(bigs[i].U.uHov, { value: v, duration: .3, ease: 'expo.out' });
    ['pointerenter', 'focus'].forEach(n => el.addEventListener(n, () => hov(1))); ['pointerleave', 'blur'].forEach(n => el.addEventListener(n, () => hov(0)));
  });

  /* ------------------------------------------------------------------- pull */
  const pull = $('.pull'); let drag = null, moved = false, pullTw;
  const heroTo = (p, dur) => { pullTw?.kill(); const o = { y: scrollY }; if (REDUCED) { scrollTo({ top: p * L.hero[1], behavior: 'instant' }); return; } pullTw = gsap.to(o, { y: p * L.hero[1], duration: dur, ease: 'power2.inOut', onUpdate: () => scrollTo({ top: o.y, behavior: 'instant' }) }); };
  ['wheel', 'touchstart'].forEach(n => addEventListener(n, e => { if (!drag) pullTw?.kill(); }, { passive: true }));
  pull.addEventListener('pointerdown', e => { drag = { y: e.clientY, s: scrollY }; moved = false; pull.setPointerCapture(e.pointerId); });
  pull.addEventListener('pointermove', e => { if (!drag) return; const d = drag.y - e.clientY; if (Math.abs(d) > 5) moved = true; const p = clamp(drag.s / L.hero[1] + clamp(d / 150) * .20, 0, .21); scrollTo({ top: p * L.hero[1], behavior: 'instant' }); if (p >= .199) { drag = null; heroTo(.30, .9); } });
  const endDrag = () => { if (!drag) return; drag = null; if (moved) heroTo(scrollY / L.hero[1] > .11 ? .30 : 0, .8); };
  pull.addEventListener('pointerup', endDrag); pull.addEventListener('pointercancel', endDrag);
  pull.addEventListener('click', () => { if (!moved) heroTo(.30, 2.1); });

  /* ------------------------------------------------------------------ sound */
  let ac = null, soundOn = false; const sBtn = $('.sound');
  sBtn.addEventListener('click', () => { soundOn = !soundOn; sBtn.setAttribute('aria-pressed', soundOn); sBtn.textContent = soundOn ? 'صدا: روشن' : 'صدا: خاموش'; if (soundOn) { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); snd('pop'); } });
  function snd(kind) {
    if (!soundOn || !ac) return; const t = ac.currentTime, noise = (len, type, f, q, g, dec) => { const n = ac.sampleRate * len, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (kind === 'open' && len > 1 ? (Math.random() > .82 ? 1 : .35) : 1); const s = ac.createBufferSource(); s.buffer = b; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const a = ac.createGain(); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.0001, t + dec); s.connect(fl).connect(a).connect(ac.destination); s.start(t); };
    const o = ac.createOscillator(), a = ac.createGain(); o.frequency.setValueAtTime(kind === 'open' ? 620 : 880, t); o.frequency.exponentialRampToValueAtTime(kind === 'open' ? 140 : 260, t + .07); a.gain.setValueAtTime(.35, t); a.gain.exponentialRampToValueAtTime(.0001, t + .1); o.connect(a).connect(ac.destination); o.start(t); o.stop(t + .12);
    if (kind === 'open') { noise(.06, 'highpass', 2600, .7, .5, .05); noise(2.4, 'highpass', 5200, .4, .16, 2.3); } else noise(.05, 'bandpass', 1800, 1, .25, .05);
  }

  /* -------------------------------------------------------------- navigation */
  const veil = $('.veil'), menuBtn = $('.menu-btn');
  const setMenu = on => { document.body.classList.toggle('menu-open', on); menuBtn.setAttribute('aria-expanded', on); menuBtn.textContent = on ? 'بستن' : 'فهرست'; if (on) gsap.fromTo('#menu a', { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: .7, ease: 'expo.out', stagger: .07, delay: .05, clearProps: 'transform,opacity' }); };
  menuBtn.addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
  addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); menuBtn.focus(); } });
  function jump(hash) {
    const el = $(hash); if (!el) return; pullTw?.kill();
    gsap.timeline().to(veil, { opacity: 1, duration: .24, ease: 'power2.out' })
      .add(() => { setMenu(false); measure(); scrollTo({ top: hash === '#hero' ? 0 : Math.ceil(pageY(el)), behavior: 'instant' }); sy = scrollY; snap = true; el.focus?.({ preventScroll: true }); history.replaceState(null, '', hash === '#hero' ? location.pathname + location.search : hash); })
      .to(veil, { opacity: 0, duration: .55, ease: 'power2.inOut' }, '+=.06');
  }
  $$('[data-jump]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); jump(a.hash); }));
  $('.again').addEventListener('click', () => jump('#hero'));
  const navA = $$('#menu a');

  /* ------------------------------------------------------- entrances, buy list */
  function entrances() {
    const from = (els, trg) => gsap.from(els, { y: REDUCED ? 0 : 44, opacity: 0, duration: REDUCED ? .4 : 1.05, ease: 'expo.out', stagger: .075, scrollTrigger: { trigger: trg, start: 'top 84%', toggleActions: 'play none none reverse' } });
    FLAVOURS.forEach(f => { const s = $('#' + f.id); gsap.from($$('.fl-txt>*', s), { y: REDUCED ? 0 : 60, opacity: 0, duration: .95, ease: 'expo.out', stagger: .08, scrollTrigger: { trigger: s, start: 'top 42%', toggleActions: 'play none none reverse' } }); });
    $$('[data-in]').forEach(e => from(e, e)); $$('[data-in-group]').forEach(g => from([...g.children], g));
    gsap.from('.receipt>*', { y: REDUCED ? 0 : 30, opacity: 0, duration: .9, ease: 'expo.out', stagger: .07, scrollTrigger: { trigger: '.receipt', start: 'top 80%', toggleActions: 'play none none reverse' } });
    gsap.from('.since-title', { y: REDUCED ? 0 : 44, opacity: 0, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '#since', start: 'top 35%', toggleActions: 'play none none reverse' } });
  }
  $$('[data-cap]').forEach(el => { const i = +el.dataset.cap, on = () => liftCap(i, true), off = () => liftCap(i, false); el.addEventListener('pointerenter', on); el.addEventListener('pointerleave', off); el.addEventListener('focusin', on); el.addEventListener('focusout', off); });
  $$('.board a').forEach((a, i) => { const pick = () => { if (restPick === i) return; restPick = i; $$('.board a').forEach((b, j) => b.classList.toggle('on', j === i)); if (!REDUCED) gsap.fromTo(wob, { v: 1 }, { v: 0, duration: 1.3, ease: 'elastic.out(1,.32)' }); }; ['pointerenter', 'focus', 'pointerdown'].forEach(n => a.addEventListener(n, pick)); });
  // on phones there is no hover: the shop in the middle of the screen lifts its cap
  const years = $$('.years li'); let yearNow = -1;
  function setYear(i) { if (i === yearNow) return; const a = years[yearNow], b = years[i]; yearNow = i; if (a) gsap.to(a, { autoAlpha: 0, duration: .22, ease: 'power2.out', overwrite: true }); if (b) { gsap.set(b, { autoAlpha: 1, overwrite: true }); gsap.fromTo(b.children, { y: REDUCED ? 0 : 36, opacity: 0 }, { y: 0, opacity: 1, duration: .85, ease: 'expo.out', stagger: .08, overwrite: true }); } }

  let inkNow = '';
  function setInk() {
    const y = scrollY + 40; let dark = false; root.classList.toggle('in-rest', y >= L.tops[6] && y < L.tops[7]);
    if (y >= L.tops[0]) { for (let i = 0; i < 6; i++) if (y >= L.tops[i] && y < L.tops[i + 1]) dark = FLAVOURS[i].dark; }
    else if (scrollY > L.hero[1] * .7 && chosen >= 0) dark = FLAVOURS[chosen].dark;
    else if (scrollY < L.hero[1] * .60) dark = true;
    const v = dark ? '#2a0e07' : '#EFE6D2'; if (v !== inkNow) { inkNow = v; root.style.setProperty('--ink', v); }
    const s = scrollY + HH * .45, cur = s >= L.foot ? 4 : s >= L.co ? 3 : s >= L.buy ? 2 : s >= L.since[0] ? 1 : s >= L.tops[0] ? 0 : -1;
    document.body.classList.toggle('solid', scrollY > L.tops[6] + 40);
    navA.forEach((a, i) => i === cur ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  }

  /* ------------------------------------------------------------------- frame */
  let sy = scrollY, vel = 0, snap = false, poppedSnd = false, time = 0, intro = { k: REDUCED ? 1 : 0 }, stepP = -1, stepK = 1;
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mouse.x = e.clientX / W - .5; mouse.y = e.clientY / HH - .5; } }, { passive: true });
  const tmp = V3();
  function applyCam(p) {
    cam.position.copy(p.p); if (!REDUCED) { cam.position.x += mouse.sx * .22; cam.position.y -= mouse.sy * .12; }
    cam.lookAt(p.t); cam.setViewOffset(W, HH, p.s * W, (p.sy || 0) * HH, W, HH);
  }
  function heroProgress() {
    let p = clamp(sy / L.hero[1]);
    if (!REDUCED) return p;
    const stops = [0, .20, .34, .64, 1], s = stops[p < .1 ? 0 : p < .27 ? 1 : p < .46 ? 2 : p < .72 ? 3 : 4];   // still frames, cross-faded
    if (stepP < 0) stepP = s; if (s !== stepP && stepK === 1) { stepK = 0; gsap.timeline().to(veil, { opacity: 1, duration: .28 }).add(() => { stepP = s; stepK = 1; }).to(veil, { opacity: 0, duration: .45 }); }
    return stepP;
  }
  function update(dt) {
    if (!REDUCED) time += dt; G.uTime.value = time;
    const y = scrollY; if (snap || REDUCED) { sy = y; vel = 0; snap = false; } else { const k = 1 - Math.exp(-dt * 7.5); sy += (y - sy) * k; if (Math.abs(y - sy) < .3) sy = y; }
    mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 3)); mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 3));
    const p = heroProgress(); T.progress(p);
    if (p > .208 && !poppedSnd) { poppedSnd = true; snd('open'); } if (p < .15) poppedSnd = false;

    const inHeroBar = y < L.tops[0] - HH * .5 && p < SWAP, sinceTop = L.tops[7], overlay = y > sinceTop - HH && y < sinceTop, inBar = inHeroBar || y > sinceTop - HH;
    bar.visible = inBar && !inHeroBar; G.uStudio.value = inBar && !inHeroBar ? 0 : 1; liquid.visible = !inBar || overlay || inHeroBar; studio.visible = !inBar || inHeroBar; studio.position.y = inHeroBar ? 1.31 : 0; veilQ.visible = false; heroF.visible = false;
    LU.uOver.value = overlay ? 1 : 0; liquid.renderOrder = overlay ? 50 : -10; liquid.material.transparent = overlay;
    LU.uFoam.value = 0; LU.uPre.value = inHeroBar ? 1 : 0; LU.uSpin.value = REDUCED ? 0 : sy / HH * .22;

    /* boundary between two flavours: it follows the real scroll so text always sits on its own colour */
    let lvl = -.5, A = null, B = null, act = 0, enter = 0;
    if (y >= L.tops[0] - HH) {
      for (let i = 0; i < 8; i++) if (y >= L.tops[i] - HH) act = i;
      enter = clamp((y - L.tops[act] + HH) / HH); if (enter < 1) lvl = enter;
    }
    const info = i => i < 0 ? null : i < 6 ? FLAVOURS[i] : restNow;
    const studioOn = !inBar || overlay;
    { const r = REST[restPick], k = 1 - Math.exp(-dt * 11); restNow.lin.lerp(r.lin, k); restNow.liqC.lerp(r.liqC, k); restNow.cloud += (r.cloud - restNow.cloud) * k; restNow.dens += (r.dens - restNow.dens) * k; restNow.inkD += ((r.d || 0) - restNow.inkD) * k; }
    if (studioOn) {
      const inHero = y < L.tops[0] - HH;
      heroU.uOwn.value = 1; heroU.uOwnC.value.copy(HERO.liqC); heroU.uOwnD.value = HERO.dens;
      A = inHero || act === 0 && enter < 1 ? null : enter < 1 ? info(act - 1) : info(act); B = info(Math.min(act, 6));
      if (A) { G.uBgA.value.copy(A.lin); G.uLiqA.value.copy(A.liqC); LU.uFR.value = 0; }
      else { G.uBgA.value.copy(heroBase.lin); if (p < .72) G.uBgA.value.copy(HERO.lin); LU.uFR.value = flood.r; if (chosen >= 0 && enter > 0) { G.uLiqA.value.copy(FLAVOURS[chosen].liqC); } else G.uLiqA.value.copy(HERO.liqC); }
      G.uBgB.value.copy(B.lin); G.uLiqB.value.copy(B.liqC); const a = A || HERO;
      G.uCloud.value.set(a.cloud, B.cloud); G.uDens.value.set(a.dens, B.dens);
      LU.uSurf.value = act === 0 && enter < 1 ? st.surf : 0;
      const cit = i => [1, 0, 1, 0, 0, 1, 0][i] ?? 0, sX = i => (i % 2 ? 1 : -1) * Math.min(.98, W / HH * .56) / 1.72, bi = Math.min(act, 6), ai = enter < 1 ? bi - 1 : bi, e2 = enter < 1 ? enter : 0, hid = act === 7 ? enter : 0;
      if (inHero || ai < 0) LU.uCA.value.set(-.9, .75 + e2 * .8, inHero || ai < 0 ? -1 : 0); else LU.uCA.value.set(sX(ai), .02 + e2 * 1.3 + hid * 1.3, cit(ai)); LU.uCB.value.set(sX(bi), .02 - (enter < 1 ? 1 - enter : 0) * 1.1, cit(bi));
    } else { G.uLiqA.value.copy(HERO.liqC); G.uLiqB.value.copy(HERO.liqC); G.uCloud.value.set(0, 0); G.uDens.value.set(HERO.dens, HERO.dens); heroU.uOwn.value = 0; }
    G.uLevel.value = studioOn ? lvl : -.5;
    if (chosen >= 0 && p < .66) { regrow(chosen); chosen = -1; heroBase = HERO; flood.r = 0; go.hidden = true; }   // rewinding undoes the flood

    /* ---- bar */
    if (inBar) {
      const P = inHeroBar ? track(HK(mob), p) : barPose(sy); if (inHeroBar && intro.k < 1) P.p.z += (1 - intro.k) * .9;
      applyCam(P); const cx = P.t.x; wall.position.x = table.position.x = cx; const lx = inHeroBar ? 0 : cx;
      const dim = inHeroBar ? 1 : lerp(1, .62, smooth(X.crate, X.foot, cx)); G.uLamp.value.set(lx - (mob ? 1.05 : 1.55), 2.15, -1.42); G.uLampI.value = (mob ? 1.75 : 2.15) * dim * lerp(.25, 1, intro.k);
      row.visible = !inHeroBar && cx > X.buy + 3; capsG.visible = Math.abs(cx - X.buy) < 7; crateG.visible = Math.abs(cx - X.crate) < 7;
      const atFoot = cx < X.crate - 3; footCap.visible = atFoot; bottle.visible = inHeroBar || atFoot;
      bottle.position.set(inHeroBar ? 0 : X.foot, 0, 0); bottle.rotation.set(0, inHeroBar ? -.10 : .25, 0); bottle.scale.setScalar(1);
      BODY = LEMON; lemonB.visible = true; genB.visible = false; heroU.uClip.value = 0; cap.visible = inHeroBar; heroU.uFill.value = inHeroBar ? lerp(2.01, 1.93, st.foam) : .13; heroU.uWet.value = inHeroBar ? 1 : .55;
      G.uBot.value.set(...(inHeroBar ? [0, 1, 1, 1] : cx > X.buy + 3 ? [X.since, GAP, VARS.length, 1] : atFoot ? [X.foot, 1, 1, 1] : [0, 1, 1, 0]));
      { const q = clamp((X.since - cx) / GAP, 0, VARS.length - 1), i = Math.floor(q), a = TL_LIQ[i], b = TL_LIQ[Math.min(i + 1, VARS.length - 1)], k = q - i; if (inHeroBar) G.uTab.value.copy(HERO.liqC); else if (atFoot) G.uTab.value.setRGB(.16, .13, .09); else G.uTab.value.setRGB(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)); }
      if (inHeroBar) {                                             // bend, pop, spin away
        G.uBgA.value.copy(FLAVOURS[0].lin); G.uBgB.value.copy(FLAVOURS[0].lin); G.uLevel.value = -.5; LU.uFR.value = 0; LU.uSurf.value = 0; LU.uCA.value.set(REDUCED ? 0 : -mouse.sx * .10, .02 + (REDUCED ? 0 : mouse.sy * .06), 1); LU.uCB.value.copy(LU.uCA.value);
        BU.uW.value = 3.44 * (W / HH) + 1; BU.uRise.value = REDUCED ? 0 : p * 5; BU.uFwd.value = 0; BU.uK.value = .8; BU.uDark.value = 1; BU.uAl.value = .75; bigs.forEach(b => b.m.visible = false); fruit.forEach(f => f.visible = false); spl.visible = false; bubBox.style.visibility = 'hidden';
        updateHeroSet(p, time);
        { const up = 1 - smooth(.01, .13, p), tl = (.115 + (REDUCED ? 0 : Math.sin(time * .7) * .012)) * up + fall.y * .95; bottle.rotation.set(0, -.04 + fall.y * 1.6, tl); tmp.set(0, 1.2, 0).applyEuler(bottle.rotation); bottle.position.set(-tmp.x, 1.2 - tmp.y + fall.y * 3.3 + (REDUCED ? 0 : Math.sin(time * .9) * .018 * up), 0); bottle.updateMatrixWorld(); }
        const k = st.pop, e = st.bend; uBend.value = Math.min(1, e * 1.1) * (1 - k * .35);
        cap.position.set(e * -.012 + k * (mob ? .45 : .92), H - .052 + e * .02 + Math.sin(Math.min(k, 1) * Math.PI * .72) * .52, k * k * 1.75);
        cap.rotation.set(k * 7.6, k * 3.4, e * .24 + k * 5.2); cap.visible = k < .995;
        updateFoam(st.foam, time);
        if (p > .412) { veilQ.visible = st.veil > .001; foamVeil(st.veil); }
        // the handle sits just under the cap
        tmp.set(.15, H - .06, 0).applyMatrix4(bottle.matrixWorld).project(cam); pull.style.transform = `translate(${((tmp.x * .5 + .5) * W + (mob ? 46 : 58)).toFixed(1)}px,${((-tmp.y * .5 + .5) * HH + 4 - st.bend * 26).toFixed(1)}px)`;
      } else foam.visible = false;
      if (bottle.visible) { updateSlides(time); updateFizz(time, inHeroBar ? st.pop * 1.4 : 0); }
    }
    pull.style.opacity = inHeroBar ? st.pull * intro.k : 0; pull.style.visibility = inHeroBar && st.pull > .05 ? 'visible' : 'hidden';

    /* ---- studio */
    if (!inBar) {
      cam.position.set(REDUCED ? 0 : mouse.sx * .3, REDUCED ? 0 : -mouse.sy * .2, 6); cam.lookAt(0, 0, 0); cam.clearViewOffset();
      const fIdx = act - 1 + smooth(.12, .9, enter), inHero = y < L.tops[0] - HH, vh = 3.44;
      if (inHero && st.veil > .001) { LU.uFoam.value = st.veil; }
      BU.uW.value = vh * (W / HH) + 1; BU.uRise.value = REDUCED ? 0 : st.rise + Math.max(0, (sy - L.hero[1]) / HH) * 1.5; BU.uFwd.value = REDUCED ? 0 : st.fwd; BU.uK.value = mob ? .85 : 1; BU.uDark.value = (B && enter > .5 ? B.dark : A?.dark) ? 1 : 0;
      BU.uAl.value = act >= 6 ? .28 : 1;
      // flavour bubbles
      const showBig = p > .69 && enter < 1 && act === 0 || p > .69 && inHero; bubBox.style.visibility = showBig && st.big > .55 ? 'visible' : 'hidden';
      const lift = act === 0 && !inHero ? (y - (L.tops[0] - HH)) / HH * vh : 0;
      bigs.forEach((b, i) => {
        b.m.visible = showBig && b.U.uPop.value < .99; if (!showBig) return;
        const k = clamp((st.big - i * .09) / .55), e = 1 - Math.pow(1 - k, 4), bob = REDUCED ? 0 : 1;
        b.m.position.set(b.base.x + Math.sin(time * .5 + i * 2) * .04 * bob, lerp(-3.4, b.base.y, e) + Math.sin(time * .7 + i * 1.3) * .05 * bob + lift, b.base.z);
        const r = b.r * (.35 + .65 * e) * b.grow; b.m.scale.setScalar(Math.max(r, .001) * (1 + b.U.uHov.value * .06));
        tmp.copy(b.m.position).project(cam); const sx = (tmp.x * .5 + .5) * W, syy = (-tmp.y * .5 + .5) * HH, pr = b.r / (vh / 2) * HH / 2 * (6 / (6 - b.base.z)); b.scr.x = sx; b.scr.y = syy;
        const el = bubBtns[i], d = Math.round(pr * 2); if (el._d !== d) { el._d = d; el.style.width = el.style.height = d + 'px'; }
        el.style.transform = `translate(${(sx - pr).toFixed(1)}px,${(syy - pr + (inHero ? 0 : 0)).toFixed(1)}px)`; if (!b.pop) el.style.opacity = smooth(.75, 1, k);
      });
      spl.visible = burst.t < 1; if (spl.visible) { splS.forEach((s, i) => { const d = burst.r * .8 + s.v * burst.t; o3.position.copy(burst.o).addScaledVector(s.d, d); o3.position.y -= burst.t * burst.t * .5; o3.rotation.set(0, 0, 0); o3.scale.setScalar(s.s * (1 - burst.t) + 1e-4); o3.updateMatrix(); spl.setMatrixAt(i, o3.matrix); }); spl.instanceMatrix.needsUpdate = true; }
      // bottle: enters from below, swaps side with every flavour, leaves upward
      const showB = act > 0 || enter > 0 && !inHero; const leave = smooth(L.tops[7] - HH * 1.45, L.tops[7] - HH * 1.02, sy); bottle.visible = showB && leave < .999; foam.visible = false; cap.visible = true; uBend.value = 0; cap.position.set(0, H - .052, 0); cap.rotation.set(0, 0, 0);
      if (bottle.visible) {
        const i0 = clamp(Math.floor(fIdx), 0, 6), fr = clamp(fIdx - i0), side = i => i % 2 ? 1 : -1, sx = lerp(side(i0), side(Math.min(i0 + 1, 6)), fr);
        const into = fIdx < 0 ? -fIdx : 0, out = leave, drift = clamp((sy - L.tops[clamp(act, 0, 6)]) / (HH * .5), -1, 1);
        const sc = mob ? .86 : 1.18, cx = mob ? sx * -.04 : sx * Math.min(.98, W / HH * .56), cy = mob ? .50 : 0;
        bottle.scale.setScalar(sc); bottle.rotation.set(.10, sx * -.10 + fIdx * TAU + drift * .16, sx * -.17 - drift * .05 + wob.v * .12 + into * .7, 'ZXY');
        tmp.set(0, H * .5 * sc, 0).applyEuler(bottle.rotation); bottle.position.set(cx - tmp.x, cy - tmp.y + into * 3.9 + out * 4.4 + (REDUCED ? 0 : Math.sin(time * .8) * .03), -tmp.z);
        heroU.uFill.value = 2.01; heroU.uWet.value = .85; genU.uWet.value = .8; { const f = Math.round(clamp(fIdx, 1, 6)); if (f < 6) genU.uInk.value.copy(FLAVOURS[f].dark ? INK_D : INK_L); else genU.uInk.value.lerpColors(INK_L, INK_D, restNow.inkD); }
        const both = act === 1 && enter < 1; lemonB.visible = act === 0 || both; genB.visible = act > 0; heroU.uClip.value = both ? 1 : 0; genU.uClip.value = both ? -1 : 0; BODY = fIdx < .5 ? LEMON : GENERIC; updateSlides(time); updateFizz(time, .4);
      }
      fruit.forEach((g, i) => {
        const mid = L.tops[i], off = (sy - mid) / HH, on = off > -1.15 && off < 1.6; g.visible = on && (act > 0 || enter > 0); if (!g.visible) return;
        const oy = off < 0 ? off * vh * 1.35 : Math.max(0, off - .5) * vh * 1.35;
        g.children.forEach(c => { const u = c.userData, pp = mob ? u.mob : u.p, z = pp.z; c.position.set(pp.x * (mob ? clamp(W / HH / .462, .8, 1.5) : Math.min(1.25, W / HH / 1.45)), pp.y + (mob ? -.12 : 0) + oy * (1 + z * .22) + (REDUCED ? 0 : Math.sin(time * .6 + u.s) * .06), z); c.rotation.set(u.r.x + Math.sin(time * .3 + u.s) * .12 + off * .5, u.r.y + time * .06, u.r.z + off * .6); c.scale.setScalar(mob ? .60 : 1); });
      });
      bubBtns.length;
    } else { bubBox.style.visibility = 'hidden'; if (!inHeroBar && !(cam.view?.enabled)) cam.clearViewOffset(); }

    /* ---- since captions */
    if (y > sinceTop - HH * .5 && y < L.since[1] + HH) { const q = clamp((sy - L.since[0]) / (L.since[1] - L.since[0])); setYear(Math.round(tlIndex(q))); } else setYear(-1);
    if (mob && y > L.buy - HH && y < L.co) { let best = -1; shopEls.forEach((el, i) => { const r = el.getBoundingClientRect(), m = r.top + r.height / 2; if (m > HH * .55 && m < HH * .80) best = i; }); if (best !== shopNow) { if (shopNow >= 0) { liftCap(shopNow, false); shopEls[shopNow].classList.remove('on'); } if (best >= 0) { liftCap(best, true); shopEls[best].classList.add('on'); } shopNow = best; } }
    if (bloom) bloom.strength = inBar && !overlay && !inHeroBar ? .32 : .0; if (grainPass) { grainPass.uniforms.uT.value = time; grainPass.uniforms.uV.value = inBar && !overlay ? inHeroBar ? .35 : 1 : .15; }
    if (bloom) bloom.enabled = bloom.strength > 0;
    setInk();
  }
  const wob = { v: 0 };
  const shopEls = $$('.shops li'); let shopNow = -1;
  // the foam veil is the same full-screen quad, used as a cover while the set changes
  function foamVeil(v) { VU.uVA.value = v; }

  function render() {
    if (LU.uPre.value) { renderer.setRenderTarget(backRT); renderer.render(backScene, cam); renderer.setRenderTarget(null); }
    composer ? composer.render() : renderer.render(scene, cam); }

  /* ---- adaptive quality: resolution first, then bloom, then transmission */
  const Q = { acc: 0, n: 0, hold: 0, log: [] };
  function adapt(ms) {
    if (params.has('noadapt')) return; if (Q.hold > 0) { Q.hold--; return; }
    if (ms > 200) return; Q.acc += ms; if (++Q.n < 45) return; const avg = Q.acc / Q.n; Q.acc = Q.n = 0;
    if (avg > 18.8) {
      if (dpr > 1) dpr = Math.max(1, dpr - .25); else if (tier === 'high' && bloom && composer.passes.includes(bloom) && !Q.nb) { Q.nb = true; composer.removePass(bloom); bloom = null; } else if (tier === 'high') toLow(); else if (dpr > .85) dpr = Math.max(.85, dpr - .2); else return;
      applyDpr(); Q.hold = 30; Q.log.push([Math.round(avg * 10) / 10, dpr, tier]);
    }
  }

  /* -------------------------------------------------------------------- start */
  addEventListener('resize', () => { if (small() && Math.abs(innerWidth - W) < 2 && Math.abs($('.stage').offsetHeight - HH) < 2) return; dpr = 9; resize(); ScrollTrigger.refresh(); });
  ScrollTrigger.addEventListener('refresh', measure);
  renderer.setPixelRatio(1); dpr = 9; resize();
  entrances(); ScrollTrigger.refresh(); measure();
  tick(); await breathe();
  // compile and draw every set once so scrolling never hits a cold shader
  const vis = [bar, studio, row, capsG, crateG, bottle, foam, liquid, veilQ, heroF, spl, ...fruit]; vis.forEach(o => o.visible = true); if (renderer.compileAsync) await Promise.race([renderer.compileAsync(scene, cam), new Promise(r => setTimeout(r, 9000))]); tick();
  cam.position.set(0, 1, 8); cam.lookAt(0, 1, 0); bigs.forEach(b => b.m.visible = true); render(); liquid.visible = veilQ.visible = false; for (const x of [X.since - 3, X.since - 9, X.buy, X.crate, X.foot]) { cam.position.set(x, 1.4, 8); cam.lookAt(x, 1, 0); render(); await breathe(); } foam.visible = spl.visible = false; await breathe();
  sy = scrollY; update(0); render(); tick();

  if (location.hash && $(location.hash)) { scrollTo({ top: pageY($(location.hash)), behavior: 'instant' }); snap = true; }
  document.body.classList.remove('is-loading');
  gsap.to(loadEl, { yPercent: -100, duration: REDUCED ? .01 : 1.0, ease: 'expo.inOut', delay: .15, onComplete: () => loadEl.remove() });
  gsap.to(intro, { k: 1, duration: REDUCED ? .01 : 2.2, ease: 'expo.out', delay: .45 });
  if (!REDUCED) { gsap.to(fall, { y: 0, duration: 2.0, ease: 'elastic.out(1,.62)', delay: 1.0 }); gsap.to(fall, { sp: 1, duration: 1.7, ease: 'expo.out', delay: 1.22 }); heroI.forEach((m, i) => gsap.to(m.userData, { k: 1, duration: 1.5, ease: 'back.out(1.35)', delay: 1.20 + i * .035 })); }
  gsap.from('.hl-1 span', { yPercent: REDUCED ? 0 : 70, opacity: 0, duration: 1.1, ease: 'expo.out', stagger: .08, delay: REDUCED ? 0 : 1.3 });
  document.fonts.ready.then(() => { ScrollTrigger.refresh(); measure(); });

  let last = performance.now(), raf = 0;
  const loop = now => { raf = requestAnimationFrame(loop); const ms = now - last; last = now; update(Math.min(ms / 1000, .05)); render(); adapt(ms); };
  const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else run(); });
  run();
  window.__zz = { get tier() { return tier; }, get dpr() { return dpr; }, Q, get L() { return L; }, renderer, ready: true, get sy() { return sy; } };
}
