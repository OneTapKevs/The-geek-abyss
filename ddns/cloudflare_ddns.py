#!/usr/bin/env python3
"""
DNS dinámico para Cloudflare (The Geek Abyss).

Mantiene un registro A (por defecto mc.geek-abyss.com) apuntando a la IP pública
actual de la laptop. Pensado para ejecutarse cada 8 horas (y al arrancar) con un timer de
systemd. Sólo usa la librería estándar de Python 3.

Configuración por variables de entorno (ver ddns.env.example):
  CF_API_TOKEN    token de API de Cloudflare con permiso Zone > DNS > Edit
                  limitado a la zona geek-abyss.com (obligatorio)
  CF_ZONE_NAME    zona, por defecto geek-abyss.com
  CF_RECORDS      registros a mantener, separados por comas (por defecto mc.geek-abyss.com)
  CF_TTL          TTL si hay que crear el registro (por defecto 60 s)
  DRY_RUN=1       sólo muestra lo que haría, sin cambiar nada
"""

import ipaddress
import json
import os
import sys
import urllib.error
import urllib.request

API = "https://api.cloudflare.com/client/v4"
TOKEN = os.environ.get("CF_API_TOKEN", "").strip()
ZONE_NAME = os.environ.get("CF_ZONE_NAME", "geek-abyss.com").strip()
RECORDS = [r.strip() for r in os.environ.get("CF_RECORDS", "mc.geek-abyss.com").split(",") if r.strip()]
TTL = int(os.environ.get("CF_TTL", "60"))
DRY_RUN = os.environ.get("DRY_RUN", "") not in ("", "0", "false")

IP_SOURCES = [
    "https://1.1.1.1/cdn-cgi/trace",      # respuesta "ip=x.x.x.x"
    "https://api.ipify.org",
    "https://ifconfig.me/ip",
]


def log(msg: str) -> None:
    print(msg, flush=True)


def public_ipv4() -> str:
    """IP pública actual. Exige que dos fuentes coincidan si hay más de una disponible."""
    seen = []
    for url in IP_SOURCES:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "geek-abyss-ddns"})
            with urllib.request.urlopen(req, timeout=8) as res:
                text = res.read().decode().strip()
            if "ip=" in text:
                text = next(l[3:] for l in text.splitlines() if l.startswith("ip="))
            ip = ipaddress.IPv4Address(text)
            if ip.is_private or ip.is_loopback:
                continue
            seen.append(str(ip))
            if seen.count(str(ip)) >= 2 or len(seen) >= 2:
                break
        except (OSError, ValueError, StopIteration):
            continue
    if not seen:
        raise RuntimeError("no se pudo obtener la IP pública")
    if len(seen) >= 2 and seen[0] != seen[1]:
        raise RuntimeError(f"las fuentes de IP no coinciden: {seen}")
    return seen[0]


def cf(method: str, path: str, body: dict | None = None) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method=method,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            payload = json.load(res)
    except urllib.error.HTTPError as e:
        payload = json.load(e)
    if not payload.get("success"):
        errors = "; ".join(err.get("message", "?") for err in payload.get("errors", []))
        raise RuntimeError(f"Cloudflare {method} {path}: {errors or 'error'}")
    return payload


def main() -> int:
    if not TOKEN:
        log("Falta CF_API_TOKEN en /etc/geek-abyss/ddns.env; no hago nada.")
        return 1

    ip = public_ipv4()
    zones = cf("GET", f"/zones?name={ZONE_NAME}")["result"]
    if not zones:
        raise RuntimeError(f"la zona {ZONE_NAME} no existe o el token no tiene acceso")
    zone_id = zones[0]["id"]

    for name in RECORDS:
        found = cf("GET", f"/zones/{zone_id}/dns_records?type=A&name={name}")["result"]
        if not found:
            log(f"{name}: no existe, se crea -> {ip} (sin proxy)")
            if not DRY_RUN:
                cf("POST", f"/zones/{zone_id}/dns_records",
                   {"type": "A", "name": name, "content": ip, "ttl": TTL, "proxied": False})
            continue
        rec = found[0]
        if rec["content"] == ip:
            log(f"{name}: sin cambios ({ip})")
            continue
        log(f"{name}: {rec['content']} -> {ip}")
        if not DRY_RUN:
            # Sólo cambia la IP; conserva proxy, TTL y comentario del registro.
            cf("PATCH", f"/zones/{zone_id}/dns_records/{rec['id']}", {"content": ip})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # el timer lo reintenta en la siguiente vuelta
        log(f"ERROR: {exc}")
        sys.exit(1)
