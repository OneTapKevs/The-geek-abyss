// Easter egg: con "Próximamente" abierto, 5 clics seguidos sobre el agujero
// negro hacen que se coma toda la web. Queda todo en negro, aparece el gato
// OIIA con su música y a los 20 segundos la web vuelve a la normalidad.

const CLICKS_NEEDED = 5;
const MAX_GAP_MS = 700;        // tiempo máximo entre clics para contarlos seguidos
const SWALLOW_MS = 2600;       // lo que tarda el agujero en "comerse" la web
const SHOW_MS = 20_000;        // tiempo que se queda el gato
// Música: video oficial de W&W "OIIA OIIA (Spinning Cat)" en YouTube, incrustado
// de forma invisible (solo se oye). Se quita al terminar, lo que corta el sonido.
const YT_ID = 'IxX_QHay02M';
const YT_SRC = `https://www.youtube-nocookie.com/embed/${YT_ID}?autoplay=1&controls=0&loop=1&playlist=${YT_ID}&playsinline=1&rel=0`;

const body = document.body;
const overlay = document.querySelector('[data-oiia]');
let clicks = 0;
let lastClick = 0;
let running = false;
let player = null;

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

async function start() {
    if (!overlay) return;
    running = true;

    eat(true);
    body.classList.add('is-eaten');
    await wait(SWALLOW_MS);

    overlay.hidden = false;
    requestAnimationFrame(() => overlay.classList.add('is-on'));
    player = document.createElement('iframe');
    player.className = 'oiia__player';
    player.src = YT_SRC;
    player.allow = 'autoplay; encrypted-media';
    player.title = 'OIIA OIIA';
    player.tabIndex = -1;
    overlay.append(player);
    await wait(SHOW_MS);

    overlay.classList.remove('is-on');
    player?.remove();
    player = null;
    eat(false);
    body.classList.remove('is-eaten');
    await wait(800);
    overlay.hidden = true;
    running = false;
}
