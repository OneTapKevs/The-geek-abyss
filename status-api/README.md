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

## Instalación propuesta (pendiente de aprobación)

1. Copiar esta carpeta a `/opt/geek-abyss/status-api` en la laptop.
2. Crear `/etc/geek-abyss/status-api.env` a partir de `status-api.env.example`.
3. Instalar el servicio: `sudo cp geek-abyss-status.service /etc/systemd/system/ && sudo systemctl enable --now geek-abyss-status`.
4. Publicarlo con HTTPS sin abrir puertos del router, con Cloudflare Tunnel
   (el dominio ya está en Cloudflare): `status.geek-abyss.com` → `http://127.0.0.1:8787`.
5. Poner `https://status.geek-abyss.com` en `<meta name="status-api">` de `index.html`.

Prueba local: `python3 status_server.py` y abrir `http://127.0.0.1:8787/status`.
