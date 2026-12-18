#!/usr/bin/env python3
"""
Backend de estado de The Geek Abyss.

Se ejecuta en la laptop Debian (sólo librería estándar de Python 3, sin
dependencias) y expone un único endpoint de lectura:

    GET /status  ->  {"checked_at": ..., "drive": {...}, "minecraft": {...}}

- Minecraft: consulta real con el protocolo "Server List Ping" (el mismo que usa
  la lista de servidores del juego) y devuelve jugadores conectados/máximo.
- Drive: comprobación real del servicio (petición HTTP a DRIVE_URL o conexión
  TCP a DRIVE_HOST:DRIVE_PORT).

No usa ni guarda credenciales. Configuración por variables de entorno
(ver status-api/README.md y status-api.env.example).
"""

import json
import os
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
        elif path == "/health":
            self._json(200, {"ok": True})
        else:
            self._json(404, {"error": "not found"})

    def log_message(self, fmt, *args):
        pass  # sin logs por petición


if __name__ == "__main__":
    print(f"status-api escuchando en http://{BIND_HOST}:{BIND_PORT}  (MC {MC_HOST}:{MC_PORT})", flush=True)
    ThreadingHTTPServer((BIND_HOST, BIND_PORT), Handler).serve_forever()
