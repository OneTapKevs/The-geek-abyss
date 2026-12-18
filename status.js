// Estado del servidor de Minecraft para el panel "Server".
// Los datos vienen SIEMPRE del backend de estado (status-api/ en la laptop,
// publicado en status.geek-abyss.com), que hace la consulta real al servidor.
// Aquí no hay credenciales ni valores simulados: si el backend no responde se
// muestra "Sin datos".

const API_BASE = (document.querySelector('meta[name="status-api"]')?.content || '').trim().replace(/\/+$/, '');
const REFRESH_MS = 30_000;
const TIMEOUT_MS = 6_000;

const card = document.querySelector('[data-server]');
const $ = (name) => card?.querySelector(`[data-mc-${name}]`);
const fmt = new Intl.NumberFormat('es');

function setText(name, text) {
    const el = $(name);
    if (el) el.textContent = text;
}

function renderUnavailable(reason) {
    card.dataset.state = 'unknown';
    setText('state', 'Sin datos');
    setText('players', '–');
    setText('max', '');
    setText('version', '–');
    setText('latency', '–');
    $('sample').hidden = true;
    setText('updated', reason);
}

function render(data) {
    const mc = data?.minecraft;
    if (!mc || typeof mc.online !== 'boolean') {
        renderUnavailable('El monitor no devolvió datos del servidor.');
        return;
    }

    card.dataset.state = mc.online ? 'online' : 'offline';
    setText('state', mc.online ? 'Online' : 'Offline');
    if (mc.motd) setText('motd', mc.motd);

    if (mc.online && mc.players && Number.isFinite(mc.players.online)) {
        setText('players', fmt.format(mc.players.online));
        setText('max', Number.isFinite(mc.players.max) ? ` / ${fmt.format(mc.players.max)}` : '');
    } else {
        setText('players', mc.online ? '–' : '0');
        setText('max', '');
    }
    setText('version', mc.online && mc.version ? mc.version : '–');
    setText('latency', mc.online && Number.isFinite(mc.latency_ms) ? `${mc.latency_ms} ms` : '–');

    const list = $('sample');
    const names = mc.online && Array.isArray(mc.players?.sample) ? mc.players.sample : [];
    list.replaceChildren(...names.map((n) => {
        const li = document.createElement('li');
        li.textContent = n;
        return li;
    }));
    list.hidden = names.length === 0;

    const when = data?.checked_at ? new Date(data.checked_at * 1000) : new Date();
    setText('updated', `Comprobado a las ${when.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`);
}

async function refresh() {
    if (!card) return;
    if (!API_BASE) {
        renderUnavailable('Monitor de estado sin configurar.');
        return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(`${API_BASE}/status`, { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        render(await res.json());
    } catch {
        renderUnavailable('No se pudo contactar con el monitor de estado.');
    } finally {
        clearTimeout(timer);
    }
}

// Copiar la dirección del servidor
card?.querySelector('[data-copy]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const label = btn.querySelector('[data-copy-label]');
    try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        label.textContent = 'Copiada';
    } catch {
        label.textContent = 'No se pudo copiar';
    }
    setTimeout(() => { label.textContent = 'Copiar'; }, 1800);
});

refresh();
let interval = setInterval(refresh, REFRESH_MS);
document.addEventListener('visibilitychange', () => {
    clearInterval(interval);
    if (!document.hidden) {
        refresh();
        interval = setInterval(refresh, REFRESH_MS);
    }
});
document.addEventListener('geekabyss:view', (e) => {
    if (e.detail?.view === 'server') refresh();
});
