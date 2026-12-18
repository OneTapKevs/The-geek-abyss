// Cambia entre la vista principal (Discord) y las vistas de servidores.
// La vista activa se guarda en <body data-view="..."> y se avisa al resto de
// scripts (p. ej. el agujero negro) con el evento "geekabyss:view".
//
// En la vista "Server" los paneles (Minecraft, Project Zomboid, Drive) forman
// un carrusel: se cambia con la rueda del ratón, deslizando en táctil, con las
// flechas del teclado o con las pestañas de arriba.

const body = document.body;
const discord = document.querySelector('[data-discord]');
const news = document.getElementById('news-card');
const carousel = document.querySelector('[data-carousel]');
const slides = [
    { panel: document.getElementById('server-card'), view: 'server' },
    { panel: document.getElementById('zomboid-card'), view: 'server' },
    { panel: document.getElementById('drive-card'), view: 'drive' },
].filter((s) => s.panel);
const tabs = [...document.querySelectorAll('[data-slide-to]')];
const CAROUSEL_VIEWS = new Set(['server', 'drive']);
let current = 0;

function emit(view) {
    document.dispatchEvent(new CustomEvent('geekabyss:view', { detail: { view } }));
}

function markNav(view) {
    if (view === 'drive') view = 'server';   // Drive vive dentro de Server
    document.querySelectorAll('[data-view-toggle]').forEach((el) => {
        el.setAttribute('aria-pressed', String(el.dataset.viewToggle === view));
    });
}

function showSlide(index, dir = 0) {
    current = (index + slides.length) % slides.length;
    slides.forEach((s, i) => {
        s.panel.hidden = i !== current;
        if (i === current) s.panel.dataset.enter = dir > 0 ? 'next' : dir < 0 ? 'prev' : '';
    });
    tabs.forEach((t) => {
        const on = Number(t.dataset.slideTo) === current;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
    });
}

// Cambia de panel dentro del carrusel (sin salir de la vista de servidores)
function goToSlide(index, dir) {
    if (!CAROUSEL_VIEWS.has(body.dataset.view)) return;
    const target = (index + slides.length) % slides.length;
    if (target === current) return;
    showSlide(target, dir ?? (target > current ? 1 : -1));
    // quita el resaltado de foco de la opción de la barra que se pulsó antes
    if (document.activeElement?.closest?.('.navbar')) document.activeElement.blur();
    const view = slides[current].view;
    body.dataset.view = view;
    markNav(view);
    emit(view);
}

function setView(view) {
    const inServers = CAROUSEL_VIEWS.has(body.dataset.view);
    let next = (inServers && CAROUSEL_VIEWS.has(view)) || body.dataset.view === view ? 'home' : view;

    const inCarousel = CAROUSEL_VIEWS.has(next);
    if (carousel) carousel.hidden = !inCarousel;
    if (inCarousel) {
        showSlide(0);   // Server abre siempre en el primer panel (Minecraft)
        next = slides[0].view;
    }
    body.dataset.view = next;
    if (discord) discord.hidden = next !== 'home';
    if (news) news.hidden = next !== 'news';

    markNav(next);
    emit(next);
}

document.querySelectorAll('[data-view-toggle]').forEach((el) => {
    el.addEventListener('click', () => setView(el.dataset.viewToggle));
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setView(el.dataset.viewToggle);
        }
    });
});

// "Discord" y "The Geek Abyss" en la barra superior: vuelven a la vista inicial
function goHome(e) {
    e.preventDefault();
    if (body.dataset.view !== 'home') setView('home');
}
document.querySelectorAll('[data-view-home]').forEach((el) => {
    el.addEventListener('click', goHome);
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') goHome(e);
    });
});

document.querySelectorAll('[data-view-close]').forEach((el) => {
    el.addEventListener('click', () => setView('home'));
});

tabs.forEach((t) => t.addEventListener('click', () => goToSlide(Number(t.dataset.slideTo))));

// ---------- Rueda del ratón ----------
const WHEEL_STEP = 40;      // desplazamiento acumulado necesario para cambiar
const WHEEL_LOCK_MS = 650;  // pausa tras cada cambio (evita saltar varios de golpe)
let wheelSum = 0;
let wheelLockedUntil = 0;
let wheelResetTimer;

window.addEventListener('wheel', (e) => {
    if (!CAROUSEL_VIEWS.has(body.dataset.view)) return;
    if (e.target.closest?.('.navbar')) return;   // la barra tiene su propio scroll
    e.preventDefault();
    const now = performance.now();
    if (now < wheelLockedUntil) return;
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    wheelSum += delta * (e.deltaMode === 1 ? 16 : 1);
    clearTimeout(wheelResetTimer);
    wheelResetTimer = setTimeout(() => { wheelSum = 0; }, 200);
    if (Math.abs(wheelSum) >= WHEEL_STEP) {
        const dir = Math.sign(wheelSum);
        wheelSum = 0;
        wheelLockedUntil = now + WHEEL_LOCK_MS;
        goToSlide(current + dir, dir);
    }
}, { passive: false });

// ---------- Deslizar en pantallas táctiles ----------
let touchStart = null;
window.addEventListener('touchstart', (e) => {
    if (!CAROUSEL_VIEWS.has(body.dataset.view) || e.target.closest?.('.navbar')) return;
    const t = e.touches[0];
    touchStart = { x: t.clientX, y: t.clientY };
}, { passive: true });
window.addEventListener('touchend', (e) => {
    if (!touchStart) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStart.x;
    const dy = t.clientY - touchStart.y;
    touchStart = null;
    const main = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (Math.abs(main) < 50) return;
    const dir = main < 0 ? 1 : -1;   // deslizar hacia la izquierda/arriba = siguiente
    goToSlide(current + dir, dir);
}, { passive: true });

// ---------- Teclado ----------
document.addEventListener('keydown', (e) => {
    const view = body.dataset.view;
    if (e.key === 'Escape' && view && view !== 'home') {
        setView('home');
        return;
    }
    if (!CAROUSEL_VIEWS.has(view) || e.target.closest?.('.navbar')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToSlide(current + 1, 1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToSlide(current - 1, -1);
    }
});

body.dataset.view = 'home';
