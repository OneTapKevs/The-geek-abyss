// Easter egg: con "Próximamente" abierto, 5 clics seguidos sobre el agujero
// negro hacen que se coma toda la web. Queda todo en negro, aparece el video
// del gato OIIA (con el fondo verde borrado en vivo) con su música, completo,
// y al terminar la web vuelve a la normalidad (Escape lo termina antes).

const CLICKS_NEEDED = 5;
const MAX_GAP_MS = 700;        // tiempo máximo entre clics para contarlos seguidos
const SWALLOW_MS = 2600;       // lo que tarda el agujero en "comerse" la web
const FALLBACK_MS = 20_000;    // si el video no carga, cuánto se queda la pantalla en negro
const VIDEO_SRC = 'assets/oiia.mp4';

// Chroma key: cuánto más verde que rojo/azul debe ser un píxel para borrarlo
const KEY_SOFT = 28;           // empieza a volverse transparente
const KEY_HARD = 70;           // totalmente transparente
const RENDER_W = 1280;          // resolución a la que se procesa el video

const body = document.body;
const overlay = document.querySelector('[data-oiia]');
const canvas = overlay?.querySelector('canvas');
const ctx = canvas?.getContext('2d', { willReadFrequently: true });
let clicks = 0;
let lastClick = 0;
let running = false;
let video = null;
let drawing = false;

// ¿El clic cae sobre el agujero negro? (en "Próximamente" está centrado y grande)
function onHole(e) {
    if (e.target.closest?.('.topbar, .navbar, a, button')) return false;
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.55;
    const r = Math.min(window.innerWidth, window.innerHeight) * 0.42;
    return Math.hypot(e.clientX - cx, e.clientY - cy) <= r;
}

document.addEventListener('pointerdown', (e) => {
    if (running || body.dataset.view !== 'soon' || !onHole(e)) {
        clicks = 0;
        return;
    }
    const now = performance.now();
    clicks = now - lastClick <= MAX_GAP_MS ? clicks + 1 : 1;
    lastClick = now;
    if (clicks >= CLICKS_NEEDED) {
        clicks = 0;
        start();
    }
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const eat = (active) => document.dispatchEvent(new CustomEvent('geekabyss:eat', { detail: { active } }));

// Dibuja el cuadro actual del video quitando el verde
function drawFrame() {
    if (!drawing || !video) return;
    if (video.readyState >= 2 && video.videoWidth) {
        const w = RENDER_W;
        const h = Math.round(RENDER_W * video.videoHeight / video.videoWidth);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        ctx.drawImage(video, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        const px = img.data;
        for (let i = 0; i < px.length; i += 4) {
            const r = px[i], g = px[i + 1], b = px[i + 2];
            const m = r > b ? r : b;
            const diff = g - m;
            if (diff > KEY_SOFT) {
                const a = diff >= KEY_HARD ? 0 : 1 - (diff - KEY_SOFT) / (KEY_HARD - KEY_SOFT);
                px[i + 3] = a * 255;
                px[i + 1] = m;           // quita el reflejo verde de los bordes
            }
        }
        ctx.putImageData(img, 0, 0);
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(drawFrame);
    else requestAnimationFrame(drawFrame);
}

async function start() {
    if (!overlay || !canvas) return;
    running = true;

    // El video empieza a cargarse ya (durante la animación) y se reproduce al aparecer
    video = document.createElement('video');
    video.src = VIDEO_SRC;
    video.preload = 'auto';
    video.playsInline = true;
    video.load();

    eat(true);
    body.classList.add('is-eaten');
    await wait(SWALLOW_MS);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    overlay.hidden = false;
    requestAnimationFrame(() => overlay.classList.add('is-on'));
    drawing = true;
    try {
        await video.play();
    } catch {
        // si el navegador no deja reproducir con sonido, se reproduce sin sonido
        video.muted = true;
        video.play().catch(() => {});
    }
    drawFrame();
    // Se reproduce el video completo; al terminar (o con Escape) vuelve la web
    await new Promise((resolve) => {
        const done = () => {
            document.removeEventListener('keydown', onKey);
            resolve();
        };
        const onKey = (e) => { if (e.key === 'Escape') done(); };
        document.addEventListener('keydown', onKey);
        video.addEventListener('ended', done, { once: true });
        video.addEventListener('error', () => setTimeout(done, FALLBACK_MS), { once: true });
        if (video.error) setTimeout(done, FALLBACK_MS);
    });

    overlay.classList.remove('is-on');
    eat(false);
    body.classList.remove('is-eaten');
    await wait(800);
    drawing = false;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video = null;
    overlay.hidden = true;
    running = false;
}
