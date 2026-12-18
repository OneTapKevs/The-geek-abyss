// Panel "Anuncios": últimos mensajes del canal 『🔔』anuncios de Discord.
// Los mensajes vienen del backend de estado (status-api en la laptop, ruta
// /announcements), que los lee con un bot de solo lectura. El token del bot
// nunca llega al navegador; aquí solo se recibe el texto público.

const API_BASE = (document.querySelector('meta[name="status-api"]')?.content || '').trim().replace(/\/+$/, '');
const REFRESH_MS = 60_000;
const TIMEOUT_MS = 8_000;

const card = document.querySelector('[data-news]');
const list = card?.querySelector('[data-news-list]');
const status = card?.querySelector('[data-news-status]');
const dateFmt = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
let timer;
let loaded = false;

// ---------- Formato de Discord (markdown básico) sin riesgo de HTML ----------
function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function inline(text) {
    let s = escapeHtml(text);
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
    // los enlaces se apartan para que el formato no toque sus URLs
    const links = [];
    const keep = (html) => `\u0001${links.push(html) - 1}\u0001`;
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => keep(`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`));
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<\u0001]+)/g, (_, p, u) => p + keep(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`));
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<u>$1</u>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
    s = s.replace(/\|\|([^|\n]+)\|\|/g, '$1');
    // fechas de Discord <t:1234567890:F> en la hora local del visitante
    s = s.replace(/&lt;t:(\d+)(?::[tTdDfFR])?&gt;/g, (_, n) => dateFmt.format(new Date(Number(n) * 1000)));
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
    s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => links[i]);
    return s;
}

function renderMarkdown(text) {
    const out = [];
    let para = [];
    const flush = () => {
        if (para.length) out.push(`<p>${para.join('<br>')}</p>`);
        para = [];
    };
    for (const raw of text.replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, '')).split('\n')) {
        const line = raw.trimEnd();
        const h = line.match(/^(#{1,3})\s+(.*)$/);
        if (h) {
            flush();
            out.push(h[1].length === 1 ? `<h3>${inline(h[2])}</h3>` : `<h4>${inline(h[2])}</h4>`);
        } else if (!line.trim()) {
            flush();
        } else {
            para.push(inline(line.replace(/^>\s?/, '').replace(/^[-*]\s+/, '• ')));
        }
    }
    flush();
    return out.join('');
}

// ---------- Pintar los mensajes ----------
function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
}

function safeUrl(u) {
    try {
        const url = new URL(u);
        return url.protocol === 'https:' ? url.href : null;
    } catch {
        return null;
    }
}

function renderMessage(m) {
    const li = el('li', 'news-item');
    const head = el('div', 'news-item__head');
    const avatar = safeUrl(m.avatar);
    if (avatar) {
        const img = el('img', 'news-item__avatar');
        img.src = avatar;
        img.alt = '';
        img.loading = 'lazy';
        head.append(img);
    }
    const who = el('div');
    who.append(el('div', 'news-item__author', m.author || 'Discord'));
    if (m.timestamp) {
        const t = el('time', 'news-item__date', dateFmt.format(new Date(m.timestamp)) + (m.edited ? ' (editado)' : ''));
        t.dateTime = m.timestamp;
        who.append(t);
    }
    head.append(who);
    li.append(head);

    if (m.content) {
        const body = el('div', 'news-item__body');
        body.innerHTML = renderMarkdown(m.content);   // texto ya escapado en renderMarkdown
        li.append(body);
    }
    for (const e of m.embeds || []) {
        const box = el('div', 'news-item__embed news-item__body');
        if (e.title) {
            const href = safeUrl(e.url);
            const title = el(href ? 'a' : 'strong', null, e.title);
            if (href) Object.assign(title, { href, target: '_blank', rel: 'noopener noreferrer' });
            box.append(title);
        }
        if (e.description) {
            const d = el('div');
            d.innerHTML = renderMarkdown(e.description);
            box.append(d);
        }
        const src = safeUrl(e.image);
        if (src) box.append(Object.assign(el('img', 'news-item__img'), { src, alt: '', loading: 'lazy' }));
        li.append(box);
    }
    for (const im of m.images || []) {
        const src = safeUrl(im.url);
        if (src) li.append(Object.assign(el('img', 'news-item__img'), { src, alt: '', loading: 'lazy' }));
    }
    return li;
}

function setStatus(text, state) {
    status.textContent = text;
    card.dataset.state = state;
}

async function refresh() {
    if (!card) return;
    if (!API_BASE) {
        setStatus('Los anuncios todavía no están conectados.', 'offline');
        return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(`${API_BASE}/announcements`, { cache: 'no-store', signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.configured === false) {
            list.replaceChildren();
            setStatus('Los anuncios todavía no están conectados.', 'offline');
            return;
        }
        const msgs = Array.isArray(data.messages) ? data.messages : [];
        if (!msgs.length && data.error) throw new Error(data.error);
        list.replaceChildren(...msgs.map(renderMessage));
        setStatus(msgs.length ? '' : 'Todavía no hay anuncios.', 'online');
        loaded = true;
    } catch {
        // Si ya hay anuncios en pantalla se dejan; si no, se avisa
        if (!loaded) setStatus('No se pudieron cargar los anuncios.', 'offline');
    } finally {
        clearTimeout(t);
    }
}

document.addEventListener('geekabyss:view', (e) => {
    clearInterval(timer);
    if (e.detail?.view === 'news') {
        refresh();
        timer = setInterval(refresh, REFRESH_MS);
    }
});
