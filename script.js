import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GUI } from 'three/addons/libs/lil-gui.module.min.js';

const TEXTURE_URL = 'https://i2.pickpik.com/photos/262/155/756/space-panorama-all-fantasy-51c4aa2a90eef5824032a3a4ce1e900d.jpg';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 2, 8);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0)); 
renderer.domElement.id = 'blackhole-bg';
renderer.domElement.setAttribute('aria-hidden', 'true');
document.body.prepend(renderer.domElement);

/*
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.enablePan = false;
controls.minDistance = 2.5; 
controls.maxDistance = 20;
*/
const controls = new OrbitControls(camera, renderer.domElement);

controls.enabled = false;

const vertexShader = `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = vec4(position, 1.0);
    }
`;

const fragmentShader = `
    uniform float iTime;
    uniform vec2 iResolution;
    uniform sampler2D iChannel0;
    uniform vec3 iCameraPos;
    uniform vec3 iCameraDir;
    uniform vec3 iCameraUp;
    uniform vec3 iCameraRight;
    
    uniform float uGravity;
    uniform float uDiscRadiusMin;
    uniform float uDiscRadiusMax;
    uniform float uDiscIntensity;
    uniform vec3 uDiscColor;
    uniform vec2 uOffset;   // desplazamiento del agujero negro en pantalla (descentrado)
    uniform float uZoom;    // tamaño aparente del agujero negro (1 = normal)

    varying vec2 vUv;

    #define MAX_STEPS 40
    #define MAX_DIST 30.0
    #define PI 3.14159265

    float hash(vec2 p) {
        p = 50.0 * fract(p * 0.3183099 + vec2(0.71, 0.113));
        return -1.0 + 2.0 * fract(p.x * p.y * (p.x + p.y));
    }

    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    float fbm(vec2 p) {
        float f = 0.0;
        float m = 0.5;
        for (int i = 0; i < 2; i++) {
            f += m * noise(p);
            p *= 2.0;
            m *= 0.5;
        }
        return f;
    }

    vec3 getBackground(vec3 dir) {
        vec2 uv = vec2(0.5 + atan(dir.z, dir.x) / (2.0 * PI), 0.5 - asin(dir.y) / PI);
        return texture2D(iChannel0, uv).rgb;
    }

    void main() {
        vec2 uv = vUv * 2.0 - 1.0;
        uv.x *= iResolution.x / iResolution.y;
        uv -= uOffset;
        uv /= uZoom;

        vec3 ro = iCameraPos;
        vec3 rd = normalize(iCameraDir + uv.x * iCameraRight + uv.y * iCameraUp);

        vec3 col = vec3(0.0);
        vec3 p = ro;
        vec3 dir = rd;
        
        float accumulatedGlow = 0.0;
        bool hitBlackHole = false;
        
        for(int i = 0; i < MAX_STEPS; i++) {
            float dist = length(p);

            if(dist < 1.0) {
                hitBlackHole = true;
                col = vec3(0.0);
                break;
            }
            
            if(dist > MAX_DIST) {
                break; 
            }

            float force = uGravity / (dist * dist);
            vec3 accel = -normalize(p) * force;
            
            dir = normalize(dir + accel * 0.2); 
            p += dir * 0.4; 

            float distToPlane = abs(p.y);
            float radius = length(p.xz);
            
            if(distToPlane < 0.2 && radius > uDiscRadiusMin && radius < uDiscRadiusMax) {
                float angle = atan(p.z, p.x);
                vec2 noiseUv = vec2(radius * 3.0, angle * 2.0 + iTime * (1.5/radius)); 
                
                float density = fbm(noiseUv);
                
                float fade = smoothstep(uDiscRadiusMin, uDiscRadiusMin + 0.5, radius) * smoothstep(uDiscRadiusMax, uDiscRadiusMax - 1.0, radius);
                float vFade = smoothstep(0.2, 0.0, distToPlane);

                float glow = density * fade * vFade * uDiscIntensity * 0.15; 
                accumulatedGlow += glow;
            }
        }

        if (!hitBlackHole) {
            col = getBackground(dir);
        }

        col += accumulatedGlow * uDiscColor;

        gl_FragColor = vec4(col, 1.0);
    }
`;

const textureLoader = new THREE.TextureLoader();
textureLoader.crossOrigin = 'Anonymous'; 

textureLoader.load(
    TEXTURE_URL, 
    function(texture) {
        document.getElementById('loading').style.display = 'none';
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        initSim(texture);
    },
    undefined, 
    function(err) {
        document.getElementById('loading').innerText = "Network Error. Generating Starfield...";
        
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, 1024, 512);
        ctx.fillStyle = '#FFFFFF';
        for(let i=0; i<600; i++) {
            const x = Math.random() * 1024;
            const y = Math.random() * 512;
            const size = Math.random() * 1.5;
            ctx.beginPath();
            ctx.arc(x, y, size, 0, Math.PI * 2);
            ctx.fill();
        }

        const dummyTex = new THREE.CanvasTexture(canvas);
        dummyTex.wrapS = THREE.RepeatWrapping;
        dummyTex.wrapT = THREE.ClampToEdgeWrapping;
        
        setTimeout(() => {
             document.getElementById('loading').style.display = 'none';
             initSim(dummyTex);
        }, 500);
    }
);

// ---------------------------------------------------------------------------
// Velocidad global del agujero negro.
// Toda la animación (cámara orbitando + tiempo del shader) avanza con
// `blackHoleSpeed.current`. Las interacciones sólo cambian el objetivo y la
// velocidad se acerca a él de forma suave (ease-in / ease-out), sin reiniciar
// nunca la animación.
// ---------------------------------------------------------------------------
const SPEED_BASE = 1.0;     // velocidad normal
const SPEED_HOVER = 6.0;    // extra ligero mientras el cursor está encima
const SPEED_CLICK = 70.0;   // extra al hacer clic / tocar
const CLICK_HOLD = 0.25;    // segundos a máxima aceleración tras el clic
const CLICK_DECAY = 1.1;    // segundos (constante de tiempo) para volver a la normalidad
const RISE_RATE = 2.6;      // qué tan rápido acelera (más alto = más rápido)
const FALL_RATE = 1.2;      // qué tan rápido desacelera

export const blackHoleSpeed = {
    current: SPEED_BASE,
    hovering: 0,
    kick: 0,
    kickHold: 0,
    boost() { this.kick = 1; this.kickHold = CLICK_HOLD; },
    update(dt) {
        if (this.kickHold > 0) this.kickHold -= dt;
        else this.kick *= Math.exp(-dt / CLICK_DECAY);
        const target = SPEED_BASE + SPEED_HOVER * this.hovering + SPEED_CLICK * this.kick;
        const rate = target > this.current ? RISE_RATE : FALL_RATE;
        this.current += (target - this.current) * (1 - Math.exp(-dt * rate));
        return this.current;
    }
};

// Delegación de eventos: cualquier elemento con [data-boost] acelera el fondo.
// pointerdown cubre ratón, lápiz y pantallas táctiles.
document.addEventListener('pointerdown', (e) => {
    if (e.target.closest && e.target.closest('[data-boost]')) blackHoleSpeed.boost();
}, { passive: true });
document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && document.activeElement?.closest?.('[data-boost]')) blackHoleSpeed.boost();
});
document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'mouse' && e.target.closest?.('[data-boost]')) blackHoleSpeed.hovering = 1;
});
document.addEventListener('pointerout', (e) => {
    const from = e.target.closest?.('[data-boost]');
    const to = e.relatedTarget?.closest?.('[data-boost]');
    if (from && !to) blackHoleSpeed.hovering = 0;
});
document.addEventListener('focusin', (e) => { if (e.target.closest?.('[data-boost]')) blackHoleSpeed.hovering = 1; });
document.addEventListener('focusout', () => { blackHoleSpeed.hovering = 0; });

// Posición del agujero negro: abajo a la derecha en pantallas anchas (el panel
// de Discord va a la izquierda) y abajo en pantallas verticales.
// En las vistas "Server" y "Drive" el agujero negro se desplaza a la izquierda para dejar
// sitio al panel del servidor, con una transición suave (ver animate()).
let currentView = 'home';
// Easter egg (easter.js): mientras "come" la web, el agujero negro se centra y crece
let eating = false;
document.addEventListener('geekabyss:eat', (e) => {
    eating = Boolean(e.detail?.active);
    blackHoleSpeed.boost();
});
document.addEventListener('geekabyss:view', (e) => {
    currentView = e.detail?.view || 'home';
    blackHoleSpeed.boost();
});

function computeOffset(target) {
    const aspect = window.innerWidth / window.innerHeight;
    if (eating) {
        target.set(0.0, 0.0);
    } else if (currentView === 'soon') {
        target.set(0.0, -0.2);             // "Próximamente": centrado bajo la barra
    } else if (currentView === 'server' || currentView === 'drive' || currentView === 'news') {
        if (aspect >= 1) target.set(-Math.min(0.42 * aspect, 0.8), -0.15);
        else target.set(0.0, 0.55);
    } else if (aspect >= 1) target.set(Math.min(0.3 * aspect, 0.6), -0.22);
    else target.set(0.0, -0.5);
    return target;
}

function initSim(bgTexture) {

    const cameraTarget = new THREE.Vector3(0, 0, 0);
    const cameraRadius = 8;
    const cameraHeight = 2;
    const cameraSpeed = 0.001;

    const geometry = new THREE.PlaneGeometry(2, 2);

    const uniforms = {
        iTime: { value: 0 },
        iResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        iChannel0: { value: bgTexture },
        iCameraPos: { value: new THREE.Vector3() },
        iCameraDir: { value: new THREE.Vector3() },
        iCameraUp: { value: new THREE.Vector3() },
        iCameraRight: { value: new THREE.Vector3() },
        uGravity: { value: 3.0 },
        uDiscRadiusMin: { value: 2.5 },
        uDiscRadiusMax: { value: 6.0 },
        uDiscIntensity: { value: 1.5 },
        uDiscColor: { value: new THREE.Color(0.0, 0.0, 0.0) },
        uOffset: { value: computeOffset(new THREE.Vector2()) },
        uZoom: { value: 1.0 }
    };

    const material = new THREE.ShaderMaterial({
        vertexShader: vertexShader,
        fragmentShader: fragmentShader,
        uniforms: uniforms,
        depthWrite: false,
        depthTest: false
    });

    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    const gui = new GUI({ autoPlace: false  });
    const physicsFolder = gui.addFolder('Physics');
    physicsFolder.add(uniforms.uGravity, 'value', 0.0, 10.0).name('Gravity Strength');
    physicsFolder.close();

    const discFolder = gui.addFolder('Accretion Disc');
    discFolder.add(uniforms.uDiscRadiusMin, 'value', 1.1, 4.0).name('Inner Radius');
    discFolder.add(uniforms.uDiscRadiusMax, 'value', 4.0, 10.0).name('Outer Radius');
    discFolder.add(uniforms.uDiscIntensity, 'value', 0.0, 10.0).name('Brightness');
    
    const params = { color: 0xff9933 }; 
    discFolder.addColor(params, 'color').name('Disc Color').onChange((val) => {
        uniforms.uDiscColor.value.setHex(val);
    });
    discFolder.close();

    const clock = new THREE.Clock();
    const cameraDir = new THREE.Vector3();
    const cameraUp = new THREE.Vector3();
    const cameraRight = new THREE.Vector3();

const offsetTarget = new THREE.Vector2();
const ZOOM_SOON = 2.5;
const ZOOM_EAT = 40;   // easter egg: el horizonte de sucesos cubre toda la pantalla
let simTime = 0;     // tiempo de simulación acumulado (nunca se reinicia)

function animate() {
    requestAnimationFrame(animate);

    // dt limitado para que al volver a la pestaña no haya saltos
    const dt = Math.min(clock.getDelta(), 0.1);
    simTime += dt * blackHoleSpeed.update(dt);

    // Desplazamiento suave del agujero negro hacia su posición objetivo
    computeOffset(offsetTarget);
    uniforms.uOffset.value.lerp(offsetTarget, 1 - Math.exp(-dt * 2.2));
    // y crece hasta ocupar casi toda la pantalla en "Próximamente"
    // en pantallas verticales se reduce para que no tape todo (depende del ancho)
    const aspectNow = window.innerWidth / window.innerHeight;
    const zoomTarget = eating ? ZOOM_EAT
        : currentView === 'soon' ? ZOOM_SOON * Math.min(1, aspectNow * 1.15) : 1.0;
    if (eating) blackHoleSpeed.hovering = 1;
    uniforms.uZoom.value += (zoomTarget - uniforms.uZoom.value) * (1 - Math.exp(-dt * (eating ? 0.9 : 1.6)));
    const t = simTime;

    // Rotación lenta de la cámara
    const angle = t * cameraSpeed;

    camera.position.x = Math.sin(angle) * cameraRadius;
    camera.position.z = Math.cos(angle) * cameraRadius;
    camera.position.y = cameraHeight;

    camera.lookAt(cameraTarget);

    uniforms.iTime.value = t;
    uniforms.iCameraPos.value.copy(camera.position);

    camera.getWorldDirection(cameraDir);
    cameraDir.normalize();

    cameraRight.crossVectors(cameraDir, camera.up).normalize();
    cameraUp.crossVectors(cameraRight, cameraDir).normalize();

    uniforms.iCameraDir.value.copy(cameraDir);
    uniforms.iCameraUp.value.copy(cameraUp);
    uniforms.iCameraRight.value.copy(cameraRight);

    renderer.render(scene, camera);
}

animate();
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if(scene.children.length > 0) {
        scene.children[0].material.uniforms.iResolution.value.set(window.innerWidth, window.innerHeight);
    }
});