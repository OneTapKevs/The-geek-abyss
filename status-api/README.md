# status-api — monitor de estado (laptop Debian)

Pequeño backend que consulta **de verdad** los servicios de la laptop Debian y
devuelve su estado a la web (`status.js`). No necesita ni guarda credenciales:
sólo hace un *Server List Ping* al servidor de Minecraft y una comprobación al
servicio de Drive, ambos en la propia laptop.

```
GET /status
{
  "checked_at": 1797546480,
  "drive":     { "online": true, "latency_ms": 4 },
  "minecraft": { "online": true, "players": { "online": 3, "max": 20 }, "version": "1.21.4", "latency_ms": 2 }
}
```

Requisitos: Python 3 (ya viene en Debian). Sin dependencias externas.

## Variables de entorno

Ver `status-api.env.example`.

| Variable | Por defecto | Uso |
|---|---|---|
| `BIND_HOST` / `BIND_PORT` | `127.0.0.1` / `8787` | Dónde escucha. Por defecto sólo local (lo publica el túnel). |
| `ALLOWED_ORIGINS` | `https://geek-abyss.com,https://www.geek-abyss.com` | Orígenes CORS permitidos. |
| `MC_HOST` / `MC_PORT` | `127.0.0.1` / `25565` | Servidor de Minecraft (Java). |
| `DRIVE_URL` | vacío | URL HTTP local del servicio Drive (p. ej. `http://127.0.0.1:8080/`). |
| `DRIVE_HOST` / `DRIVE_PORT` | `127.0.0.1` / `0` | Alternativa: comprobación TCP si Drive no es HTTP. |
| `CACHE_SECONDS` | `10` | Caché para no consultar en cada visita. |
| `DISCORD_BOT_TOKEN` | vacío | Token del bot (solo en `/etc/geek-abyss/discord.env`). |
| `ANNOUNCE_CHANNEL_ID` | vacío | ID del canal de anuncios. |
| `ANNOUNCE_LIMIT` / `ANNOUNCE_CACHE_SECONDS` | `10` / `60` | Cuántos mensajes y cuánto se guardan. |

## Anuncios de Discord (`GET /announcements`)

Devuelve los últimos mensajes del canal de anuncios para el panel "Anuncios" de
la web. Los lee un **bot de Discord de solo lectura**; su token vive solo en la
laptop, en `/etc/geek-abyss/discord.env` (permisos 600, lo carga systemd). Al
navegador solo llega el texto público de los mensajes (autor, fecha, texto e
imágenes), nunca el token.

```
GET /announcements
{ "configured": true, "checked_at": 1797600000,
  "messages": [ { "author": "...", "content": "...", "timestamp": "...", "images": [...], "embeds": [...] } ] }
```

Sin token configurado responde `{"configured": false, "messages": []}`. Los
mensajes se guardan `ANNOUNCE_CACHE_SECONDS` (60 s) para no saturar a Discord, y
si Discord falla se siguen sirviendo los últimos obtenidos.

### Crear el bot (una sola vez)

1. https://discord.com/developers/applications → **New Application**.
2. **Bot** → activar **Message Content Intent** → **Reset Token** y copiarlo
   (no pegarlo en ningún chat).
3. **OAuth2 → URL Generator**: scope `bot`, permisos **View Channels** y
   **Read Message History**. Abrir la URL y añadir el bot al servidor.
4. En la laptop: `sudo bash install-announcements.sh` (pide el token oculto,
   busca el canal con "anuncios" en el nombre y reinicia el servicio).

## Instalación propuesta (pendiente de aprobación)

1. Copiar esta carpeta a `/opt/geek-abyss/status-api` en la laptop.
2. Crear `/etc/geek-abyss/status-api.env` a partir de `status-api.env.example`.
3. Instalar el servicio: `sudo cp geek-abyss-status.service /etc/systemd/system/ && sudo systemctl enable --now geek-abyss-status`.
4. Publicarlo con HTTPS sin abrir puertos del router, con Cloudflare Tunnel
   (el dominio ya está en Cloudflare): `status.geek-abyss.com` → `http://127.0.0.1:8787`.
5. Poner `https://status.geek-abyss.com` en `<meta name="status-api">` de `index.html`.

Prueba local: `python3 status_server.py` y abrir `http://127.0.0.1:8787/status`.
