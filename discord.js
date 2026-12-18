// Miembros en línea y totales del servidor de Discord.
// Datos reales de la API pública de invitaciones de Discord (sin tokens):
// approximate_presence_count = en línea, approximate_member_count = miembros.
//
// Discord limita cuántas veces se puede consultar seguido (HTTP 429). Para que
// recargar la página muchas veces no muestre un error:
//  - el último dato bueno se guarda en el navegador (localStorage) y se usa al
//    cargar si tiene menos de CACHE_FRESH_MS, sin volver a pedirlo;
//  - si Discord responde con error, se siguen mostrando los últimos conteos
//    reales guardados y se reintenta en cuanto Discord lo permita;
//  - el aviso de error solo aparece si no hay ningún dato y fallan varios intentos.

const INVITE_CODE = 'uwkueKTesE';
const API_URL = `https://discord.com/api/v10/invites/${INVITE_CODE}?with_counts=true`;
const REFRESH_MS = 60_000;
const CACHE_KEY = 'geekabyss:discord';
const CACHE_FRESH_MS = 60_000;          // dato reciente: no se vuelve a pedir
const CACHE_MAX_AGE_MS = 24 * 3600_000; // dato demasiado viejo: se descarta
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;

const card = document.querySelector('[data-discord]');
const el = (name) => card?.querySelector(`[data-discord-${name}]`);
const fmt = new Intl.NumberFormat('es');

let timer;
let retryDelay = RETRY_MIN_MS;
let hasData = false;
let failures = 0;
const FAILS_BEFORE_NOTICE = 3;   // sin datos: avisar solo tras varios intentos

function readCache() {
    try {
        const c = JSON.parse(localStorage.getItem(CACHE_KEY));
        if (c && Number.isFinite(c.online) && Number.isFinite(c.members) &&
            Date.now() - c.at < CACHE_MAX_AGE_MS) return c;
    } catch { /* sin caché */ }
    return null;
}

function writeCache(c) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* sin espacio / modo privado */ }
}

function render(c) {
    el('online').textContent = fmt.format(c.online);
    el('members').textContent = fmt.format(c.members);
    el('note').textContent = '';
    card.dataset.state = 'ok';
    if (c.guildId && c.icon) {
        const icon = el('icon');
        const src = `https://cdn.discordapp.com/icons/${c.guildId}/${c.icon}.png?size=96`;
        if (icon.src !== src) icon.src = src;
        icon.hidden = false;
    }
    hasData = true;
}

function schedule(ms) {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(refresh, ms);
}

async function refresh() {
    if (!card) return;
    try {
        const res = await fetch(API_URL, { cache: 'no-store' });
        if (res.status === 429) {
            // Discord indica cuántos segundos esperar
            const body = await res.json().catch(() => ({}));
            const wait = Number(body.retry_after ?? res.headers.get('retry-after'));
            const err = new Error('límite de Discord');
            err.retryMs = Number.isFinite(wait) ? Math.ceil(wait * 1000) + 500 : null;
            throw err;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        const online = data.approximate_presence_count;
        const members = data.approximate_member_count;
        if (!Number.isFinite(online) || !Number.isFinite(members)) throw new Error('sin conteos');

        const c = { online, members, guildId: data.guild?.id, icon: data.guild?.icon, at: Date.now() };
        writeCache(c);
        render(c);
        retryDelay = RETRY_MIN_MS;
        failures = 0;
        schedule(REFRESH_MS);
    } catch (err) {
        // Con datos reales ya mostrados (o guardados) no se enseña error: se reintenta.
        failures += 1;
        if (!hasData && failures >= FAILS_BEFORE_NOTICE) {
            el('online').textContent = '–';
            el('members').textContent = '–';
            el('note').textContent = 'No se pudo obtener el estado de Discord.';
            card.dataset.state = 'error';
        }
        const next = Math.min(Math.max(err.retryMs ?? retryDelay, RETRY_MIN_MS), RETRY_MAX_MS);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
        schedule(next);
    }
}

function start() {
    const cached = readCache();
    if (cached) render(cached);
    const age = cached ? Date.now() - cached.at : Infinity;
    if (age < CACHE_FRESH_MS) schedule(CACHE_FRESH_MS - age);
    else refresh();
}

start();
document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (!document.hidden) start();
});
