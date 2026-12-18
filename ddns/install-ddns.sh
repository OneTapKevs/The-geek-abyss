#!/usr/bin/env bash
# Instala el actualizador de DNS dinámico. Uso: sudo bash ~/geek-abyss-setup/ddns/install-ddns.sh
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Ejecuta con sudo" >&2; exit 1; }
SRC="$(cd "$(dirname "$0")" && pwd)"
install -d -m 0755 /opt/geek-abyss/ddns /etc/geek-abyss
install -m 0644 "$SRC/cloudflare_ddns.py" /opt/geek-abyss/ddns/cloudflare_ddns.py
install -m 0644 "$SRC/geek-abyss-ddns.service" "$SRC/geek-abyss-ddns.timer" /etc/systemd/system/
ENV=/etc/geek-abyss/ddns.env
if [ ! -f "$ENV" ]; then
    install -m 0600 "$SRC/ddns.env.example" "$ENV"
fi
chmod 600 "$ENV"
if ! grep -qE '^CF_API_TOKEN=.+' "$ENV"; then
    read -r -s -p "Pega el token de API de Cloudflare (no se mostrará): " TOKEN; echo
    [ -n "$TOKEN" ] || { echo "Token vacío, cancelado." >&2; exit 1; }
    sed -i "s|^CF_API_TOKEN=.*|CF_API_TOKEN=$TOKEN|" "$ENV"
fi
systemctl daemon-reload
systemctl start geek-abyss-ddns.service || true
journalctl -u geek-abyss-ddns.service -n 5 --no-pager -o cat
systemctl enable --now geek-abyss-ddns.timer
echo "Actualizador activo: revisa la IP cada 8 horas (y al encender)."
