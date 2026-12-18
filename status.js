// Indicadores de estado de Drive y Minecraft.
// Los datos vienen SIEMPRE del backend de estado (status-api/), que hace la
// consulta real a los servicios de la laptop Debian. Aquí no hay credenciales
// ni valores simulados: si el backend no responde se muestra "Sin datos".

const API_BASE = (document.querySelector('meta[name="status-api"]')?.content || '').trim().replace(/\/+$/, '');
const REFRESH_MS = 30_000;
const TIMEOUT_MS = 6_000;

const items = {
    drive: document.querySelector('[data-service="drive"]'),
    minecraft: document.querySelector('[data-service="minecraft"]'),
};
const defaultDetail = Object.fromEntries(
    Object.entries(items).map(([k, el]) => [k, el?.querySelector('[data-detail]')?.textContent || ''])
);
const updatedEl = document.querySelector('[data-updated]');

function setState(key, state, label, detail) {
    const el = items[key];
    if (!el) return;
    const pill = el.querySelector('.status');
    pill.dataset.state = state;
    pill.querySelector('.status__label').textContent = label;
    el.querySelector('[data-detail]').textContent = detail ?? defaultDetail[key];
}

function renderUnavailable(reason, easterEgg = false) {
    for (const key of Object.keys(items)) setState(key, 'unknown', 'Sin datos');
    if (updatedEl) {
        updatedEl.textContent = reason;
        updatedEl.classList.toggle('is-faint', easterEgg);
    }
}

function render(data) {
    const drive = data?.drive;
    if (drive && typeof drive.online === 'boolean') {
        setState('drive', drive.online ? 'online' : 'offline', drive.online ? 'Online' : 'Offline');
    } else {
        setState('drive', 'unknown', 'Sin datos');
    }

    const mc = data?.minecraft;
    if (mc && typeof mc.online === 'boolean') {
        if (mc.online && mc.players && Number.isFinite(mc.players.online)) {
            const n = mc.players.online;
            const max = Number.isFinite(mc.players.max) ? ` / ${mc.players.max}` : '';
            setState('minecraft', 'online', 'Online', `${n}${max} ${n === 1 ? 'jugador conectado' : 'jugadores conectados'}`);
        } else {
            setState('minecraft', mc.online ? 'online' : 'offline', mc.online ? 'Online' : 'Offline');
        }
    } else {
        setState('minecraft', 'unknown', 'Sin datos');
    }

    if (updatedEl) {
        updatedEl.classList.remove('is-faint');
        const when = data?.checked_at ? new Date(data.checked_at * 1000) : new Date();
        updatedEl.textContent = `Estado comprobado a las ${when.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`;
    }
}

async function refresh() {
    if (!API_BASE) {
        renderUnavailable('Si lees esto saluda a mogeko', true);
        return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(`${API_BASE}/status`, { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        render(await res.json());
    } catch (err) {
        renderUnavailable('No se pudo contactar con el monitor de estado.');
    } finally {
        clearTimeout(timer);
    }
}

refresh();
let interval = setInterval(refresh, REFRESH_MS);
document.addEventListener('visibilitychange', () => {
    clearInterval(interval);
    if (!document.hidden) {
        refresh();
        interval = setInterval(refresh, REFRESH_MS);
    }
});
