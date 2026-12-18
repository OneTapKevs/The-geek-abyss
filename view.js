// Cambia entre la vista principal (Discord) y la vista "Server".
// La vista activa se guarda en <body data-view="..."> y se avisa al resto de
// scripts (p. ej. el agujero negro) con el evento "geekabyss:view".

const body = document.body;
const panels = { server: document.getElementById('server-card') };
const discord = document.querySelector('[data-discord]');

function setView(view) {
    const next = body.dataset.view === view ? 'home' : view;
    body.dataset.view = next;

    for (const [name, panel] of Object.entries(panels)) {
        if (panel) panel.hidden = next !== name;
    }
    if (discord) discord.hidden = next !== 'home';

    document.querySelectorAll('[data-view-toggle]').forEach((el) => {
        el.setAttribute('aria-pressed', String(el.dataset.viewToggle === next));
    });

    document.dispatchEvent(new CustomEvent('geekabyss:view', { detail: { view: next } }));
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

document.querySelectorAll('[data-view-close]').forEach((el) => {
    el.addEventListener('click', () => setView('home'));
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && body.dataset.view && body.dataset.view !== 'home') setView('home');
});

body.dataset.view = 'home';
