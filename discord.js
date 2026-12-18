// Miembros en línea y totales del servidor de Discord.
// Datos reales de la API pública de invitaciones de Discord (sin tokens):
// approximate_presence_count = en línea, approximate_member_count = miembros.

const INVITE_CODE = 'uwkueKTesE';
const API_URL = `https://discord.com/api/v10/invites/${INVITE_CODE}?with_counts=true`;
const REFRESH_MS = 60_000;

const card = document.querySelector('[data-discord]');
const el = (name) => card?.querySelector(`[data-discord-${name}]`);
const fmt = new Intl.NumberFormat('es');

async function refresh() {
    if (!card) return;
    try {
        const res = await fetch(API_URL, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        const online = data.approximate_presence_count;
        const members = data.approximate_member_count;
        if (!Number.isFinite(online) || !Number.isFinite(members)) throw new Error('sin conteos');

        el('online').textContent = fmt.format(online);
        el('members').textContent = fmt.format(members);
        el('note').textContent = '';
        card.dataset.state = 'ok';

        const guild = data.guild;
        // El nombre del panel se deja como está en el HTML ("The Geek Abyss").
        if (guild?.id && guild?.icon) {
            const icon = el('icon');
            icon.src = `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=96`;
            icon.hidden = false;
        }
    } catch {
        el('online').textContent = '–';
        el('members').textContent = '–';
        el('note').textContent = 'No se pudo obtener el estado de Discord.';
        card.dataset.state = 'error';
    }
}

refresh();
let timer = setInterval(refresh, REFRESH_MS);
document.addEventListener('visibilitychange', () => {
    clearInterval(timer);
    if (!document.hidden) {
        refresh();
        timer = setInterval(refresh, REFRESH_MS);
    }
});
