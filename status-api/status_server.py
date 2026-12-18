#!/usr/bin/env python3
"""
Backend de estado de The Geek Abyss.

Se ejecuta en la laptop Debian (sólo librería estándar de Python 3, sin
dependencias) y expone un único endpoint de lectura:

    GET /status         ->  {"checked_at": ..., "drive": {...}, "minecraft": {...}}
    GET /announcements  ->  {"configured": ..., "messages": [...]}

- Minecraft: consulta real con el protocolo "Server List Ping" (el mismo que usa
  la lista de servidores del juego) y devuelve jugadores conectados/máximo.
- Drive: comprobación real del servicio (petición HTTP a DRIVE_URL o conexión
  TCP a DRIVE_HOST:DRIVE_PORT).

- Anuncios: últimos mensajes del canal de anuncios de Discord, leídos con un
  bot de solo lectura. El token (DISCORD_BOT_TOKEN) vive únicamente en la
  laptop, en /etc/geek-abyss/discord.env (permisos 600); nunca se envía al
  navegador: la respuesta solo lleva el texto público de los mensajes.

Configuración por variables de entorno (ver status-api/README.md y
status-api.env.example).
"""

import json
import os
import re
import socket
import struct
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BIND_HOST = os.environ.get("BIND_HOST", "127.0.0.1")
BIND_PORT = int(os.environ.get("BIND_PORT", "8787"))
ALLOWED_ORIGINS = {
    o.strip() for o in os.environ.get(
        "ALLOWED_ORIGINS", "https://geek-abyss.com,https://www.geek-abyss.com"
    ).split(",") if o.strip()
}
MC_HOST = os.environ.get("MC_HOST", "127.0.0.1")
MC_PORT = int(os.environ.get("MC_PORT", "25565"))
DRIVE_URL = os.environ.get("DRIVE_URL", "").strip()
DRIVE_HOST = os.environ.get("DRIVE_HOST", "127.0.0.1")
DRIVE_PORT = int(os.environ.get("DRIVE_PORT", "0") or 0)
CHECK_TIMEOUT = float(os.environ.get("CHECK_TIMEOUT", "3"))
CACHE_SECONDS = float(os.environ.get("CACHE_SECONDS", "10"))
DISCORD_BOT_TOKEN = os.environ.get("DISCORD_BOT_TOKEN", "").strip()
ANNOUNCE_CHANNEL_ID = os.environ.get("ANNOUNCE_CHANNEL_ID", "").strip()
ANNOUNCE_LIMIT = max(1, min(int(os.environ.get("ANNOUNCE_LIMIT", "10") or 10), 50))
ANNOUNCE_CACHE_SECONDS = float(os.environ.get("ANNOUNCE_CACHE_SECONDS", "60"))


# --------------------------------------------------------------------------
# Minecraft Server List Ping (Java Edition)
# https://minecraft.wiki/w/Java_Edition_protocol/Server_List_Ping
# --------------------------------------------------------------------------
def _varint(value: int) -> bytes:
    out = b""
    value &= 0xFFFFFFFF
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out += bytes([byte | 0x80])
        else:
            return out + bytes([byte])


def _read_exact(sock: socket.socket, n: int) -> bytes:
    data = b""
    while len(data) < n:
        chunk = sock.recv(n - len(data))
        if not chunk:
            raise ConnectionError("conexión cerrada")
        data += chunk
    return data


def _read_varint(sock: socket.socket) -> int:
    result = 0
    for i in range(5):
        byte = _read_exact(sock, 1)[0]
        result |= (byte & 0x7F) << (7 * i)
        if not byte & 0x80:
            return result
    raise ValueError("varint demasiado largo")


def _packet(packet_id: int, payload: bytes = b"") -> bytes:
    body = _varint(packet_id) + payload
    return _varint(len(body)) + body


def _motd_raw(desc) -> str:
    if isinstance(desc, str):
        return desc
    if isinstance(desc, dict):
        return str(desc.get("text", "")) + "".join(_motd_raw(x) for x in desc.get("extra", []) or [])
    if isinstance(desc, list):
        return "".join(_motd_raw(x) for x in desc)
    return ""


def _motd_text(desc) -> str:
    """Texto plano del MOTD (puede venir como cadena o como componente JSON)."""
    text = _motd_raw(desc)
    # quitar códigos de color "§x"
    out, skip = [], False
    for ch in text:
        if skip:
            skip = False
        elif ch == "\u00a7":
            skip = True
        else:
            out.append(ch)
    return "".join(out).strip()


def query_minecraft(host: str, port: int, timeout: float) -> dict:
    start = time.monotonic()
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            sock.settimeout(timeout)
            host_bytes = host.encode("utf-8")
            handshake = (
                _varint(-1)                      # versión de protocolo (-1 = sólo estado)
                + _varint(len(host_bytes)) + host_bytes
                + struct.pack(">H", port)
                + _varint(1)                     # siguiente estado: status
            )
            sock.sendall(_packet(0x00, handshake) + _packet(0x00))
            _read_varint(sock)                   # longitud del paquete
            if _read_varint(sock) != 0x00:
                raise ValueError("respuesta inesperada")
            raw = _read_exact(sock, _read_varint(sock))
            info = json.loads(raw.decode("utf-8"))
        players = info.get("players") or {}
        version = info.get("version") or {}
        sample = [
            str(p.get("name"))[:32] for p in (players.get("sample") or [])
            if isinstance(p, dict) and p.get("name")
        ][:12]
        return {
            "online": True,
            "motd": _motd_text(info.get("description"))[:120],
            "players": {
                "online": int(players.get("online", 0)),
                "max": int(players.get("max", 0)),
                "sample": sample,
            },
            "version": version.get("name"),
            "latency_ms": round((time.monotonic() - start) * 1000),
        }
    except (OSError, ValueError, ConnectionError, json.JSONDecodeError):
        return {"online": False}


# --------------------------------------------------------------------------
# Drive
# --------------------------------------------------------------------------
def query_drive(timeout: float) -> dict:
    start = time.monotonic()
    if DRIVE_URL:
        try:
            req = urllib.request.Request(DRIVE_URL, method="GET", headers={"User-Agent": "geek-abyss-status"})
            with urllib.request.urlopen(req, timeout=timeout) as res:
                code = res.status
        except urllib.error.HTTPError as e:
            code = e.code                        # el servicio respondió (p. ej. 401 de login)
        except (OSError, ValueError):
            return {"online": False}
        return {"online": code < 500, "latency_ms": round((time.monotonic() - start) * 1000)}
    if DRIVE_PORT:
        try:
            with socket.create_connection((DRIVE_HOST, DRIVE_PORT), timeout=timeout):
                pass
            return {"online": True, "latency_ms": round((time.monotonic() - start) * 1000)}
        except OSError:
            return {"online": False}
    return {"online": None, "error": "drive sin configurar"}


# --------------------------------------------------------------------------
# Caché para no consultar los servicios en cada visita
# --------------------------------------------------------------------------
_cache = {"at": 0.0, "data": None}
_lock = threading.Lock()


def get_status() -> dict:
    with _lock:
        if _cache["data"] and time.time() - _cache["at"] < CACHE_SECONDS:
            return _cache["data"]
        data = {
            "checked_at": int(time.time()),
            "drive": query_drive(CHECK_TIMEOUT),
            "minecraft": query_minecraft(MC_HOST, MC_PORT, CHECK_TIMEOUT),
        }
        _cache.update(at=time.time(), data=data)
        return data


# --------------------------------------------------------------------------
# Anuncios de Discord (bot de solo lectura)
# https://discord.com/developers/docs/resources/message#get-channel-messages
# --------------------------------------------------------------------------
DISCORD_API = "https://discord.com/api/v10"
_MENTION_USER = re.compile(r"<@!?(\d+)>")
_MENTION_ROLE = re.compile(r"<@&(\d+)>")
_MENTION_CHANNEL = re.compile(r"<#(\d+)>")
_CUSTOM_EMOJI = re.compile(r"<a?:(\w+):\d+>")


def _discord_get(path: str):
    req = urllib.request.Request(
        DISCORD_API + path,
        headers={
            "Authorization": f"Bot {DISCORD_BOT_TOKEN}",
            "User-Agent": "DiscordBot (https://geek-abyss.com, 1.0)",
        },
    )
    with urllib.request.urlopen(req, timeout=CHECK_TIMEOUT + 3) as res:
        return json.loads(res.read().decode("utf-8"))


def _clean_content(msg: dict) -> str:
    """Cambia menciones y emojis con formato interno de Discord por texto legible."""
    text = msg.get("content") or ""
    names = {}
    for u in msg.get("mentions") or []:
        names[u.get("id")] = u.get("global_name") or u.get("username") or "usuario"
    text = _MENTION_USER.sub(lambda m: "@" + names.get(m.group(1), "usuario"), text)
    text = _MENTION_ROLE.sub("@rol", text)
    text = _MENTION_CHANNEL.sub("#canal", text)
    text = _CUSTOM_EMOJI.sub(lambda m: f":{m.group(1)}:", text)
    # <t:...> (fechas de Discord) se dejan tal cual: la web las muestra en la hora local
    return text.replace("@everyone", "@todos").replace("@here", "@aquí")


def _unwrap(msg: dict) -> dict:
    """Mensajes reenviados: el contenido real viene en message_snapshots."""
    snaps = msg.get("message_snapshots") or []
    if not msg.get("content") and snaps:
        inner = (snaps[0] or {}).get("message") or {}
        return dict(msg, content=inner.get("content") or "", embeds=inner.get("embeds") or [],
                    attachments=inner.get("attachments") or [], mentions=inner.get("mentions") or [])
    poll = msg.get("poll")
    if not msg.get("content") and poll:
        q = ((poll.get("question") or {}).get("text") or "").strip()
        opts = [((a.get("poll_media") or {}).get("text") or "").strip() for a in poll.get("answers") or []]
        return dict(msg, content="**Encuesta:** " + q + "".join("\n- " + o for o in opts if o))
    if not msg.get("content") and msg.get("sticker_items"):
        return dict(msg, content="(sticker: " + ", ".join(s.get("name", "") for s in msg["sticker_items"]) + ")")
    return msg


def _has_body(m: dict) -> bool:
    return bool(m.get("content") or m.get("embeds") or m.get("attachments"))


def _public_message(msg: dict) -> dict:
    author = msg.get("author") or {}
    avatar = None
    if author.get("id") and author.get("avatar"):
        avatar = f"https://cdn.discordapp.com/avatars/{author['id']}/{author['avatar']}.png?size=64"
    images = [
        {"url": a.get("url"), "width": a.get("width"), "height": a.get("height")}
        for a in msg.get("attachments") or []
        if (a.get("content_type") or "").startswith("image/") and a.get("url")
    ]
    embeds = []
    for e in msg.get("embeds") or []:
        img = (e.get("image") or e.get("thumbnail") or {}).get("url")
        if e.get("title") or e.get("description") or img:
            embeds.append({
                "title": e.get("title"),
                "description": e.get("description"),
                "url": e.get("url"),
                "image": img,
            })
    return {
        "id": msg.get("id"),
        "author": author.get("global_name") or author.get("username") or "Discord",
        "avatar": avatar,
        "content": _clean_content(msg),
        "timestamp": msg.get("timestamp"),
        "edited": bool(msg.get("edited_timestamp")),
        "images": images[:4],
        "embeds": embeds[:3],
    }


_ann_cache = {"at": 0.0, "data": None, "retry_at": 0.0}
_ann_lock = threading.Lock()


def get_announcements() -> dict:
    if not (DISCORD_BOT_TOKEN and ANNOUNCE_CHANNEL_ID):
        return {"configured": False, "messages": []}
    with _ann_lock:
        now = time.time()
        cached = _ann_cache["data"]
        if cached and (now - _ann_cache["at"] < ANNOUNCE_CACHE_SECONDS or now < _ann_cache["retry_at"]):
            return cached
        try:
            raw = _discord_get(f"/channels/{ANNOUNCE_CHANNEL_ID}/messages?limit={ANNOUNCE_LIMIT}")
            # Se muestran los mensajes con contenido (normales, respuestas, de bots o
            # comandos y publicaciones seguidas); se omiten avisos del sistema
            # como "fijó un mensaje" o "se unió".
            unwrapped = [_unwrap(m) for m in raw]
            messages = [
                _public_message(m) for m in unwrapped
                if m.get("type") in (0, 19, 20, 23) and _has_body(m)
            ]
            data = {"configured": True, "checked_at": int(now), "fetched": len(raw), "messages": messages}
            # Diagnóstico sin datos privados: solo tipo y qué partes traía el mensaje omitido
            skipped = [
                {"type": m.get("type"), "empty": not _has_body(m), "flags": m.get("flags"),
                 "keys": sorted(k for k in ("message_snapshots", "poll", "sticker_items", "components",
                                            "message_reference", "thread") if m.get(k))}
                for m in raw if not any(x["id"] == m.get("id") for x in messages)
            ]
            if skipped:
                data["skipped"] = skipped   # solo tipo y si venía vacío (sirve para diagnosticar)
            _ann_cache.update(at=now, data=data, retry_at=0.0)
            return data
        except urllib.error.HTTPError as e:
            if e.code == 429:
                try:
                    wait = float(json.loads(e.read().decode("utf-8")).get("retry_after", 5))
                except (ValueError, OSError):
                    wait = 5.0
                _ann_cache["retry_at"] = now + wait
            error = f"discord {e.code}"
        except (OSError, ValueError) as e:
            error = type(e).__name__
        # Si Discord falla se siguen sirviendo los últimos mensajes reales obtenidos
        if cached:
            return dict(cached, stale=True)
        return {"configured": True, "messages": [], "error": error}


class Handler(BaseHTTPRequestHandler):
    server_version = "GeekAbyssStatus/1.0"
    sys_version = ""

    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def _json(self, code: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self._cors()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/status":
            self._json(200, get_status())
        elif path == "/announcements":
            self._json(200, get_announcements())
        elif path == "/health":
            self._json(200, {"ok": True})
        else:
            self._json(404, {"error": "not found"})

    def log_message(self, fmt, *args):
        pass  # sin logs por petición


if __name__ == "__main__":
    print(f"status-api escuchando en http://{BIND_HOST}:{BIND_PORT}  (MC {MC_HOST}:{MC_PORT})", flush=True)
    ThreadingHTTPServer((BIND_HOST, BIND_PORT), Handler).serve_forever()
