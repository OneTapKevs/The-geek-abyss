#!/usr/bin/env bash
# Configuración única de LapServerOne para The Geek Abyss.
# Ejecutar en la laptop:  sudo bash ~/geek-abyss-setup/setup-laptop.sh
#
# 1. SSH: sólo entrar con llave (desactiva contraseñas). Valida antes de aplicar.
# 2. status-api: instala el monitor de estado como servicio (127.0.0.1:8787).
# 3. cloudflared: instala el cliente de Cloudflare Tunnel desde el repositorio oficial.
# No guarda contraseñas ni tokens.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
    echo "Ejecuta con sudo: sudo bash $0" >&2
    exit 1
fi

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
OWNER="${SUDO_USER:-one}"

echo "== 1/3 SSH sólo con llave"
AUTH_KEYS="/home/$OWNER/.ssh/authorized_keys"
if ! grep -q '^ssh-' "$AUTH_KEYS" 2>/dev/null; then
    echo "No hay llaves en $AUTH_KEYS. No desactivo las contraseñas para no dejarte fuera." >&2
    exit 1
fi
CONF=/etc/ssh/sshd_config.d/10-solo-llave.conf
cp -n /etc/ssh/sshd_config "/etc/ssh/sshd_config.bak-$(date +%Y%m%d)" || true
cat > "$CONF" <<'EOF'
# The Geek Abyss: acceso SSH sólo con llave
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
if sshd -t; then
    systemctl reload ssh
    echo "SSH recargado: contraseñas desactivadas (las sesiones abiertas siguen activas)."
else
    rm -f "$CONF"
    echo "La configuración de SSH no es válida; no se aplicó ningún cambio." >&2
    exit 1
fi

echo "== 2/3 Monitor de estado (status-api)"
install -d -m 0755 /opt/geek-abyss/status-api /etc/geek-abyss
install -m 0644 "$SRC_DIR/status_server.py" /opt/geek-abyss/status-api/status_server.py
if [ ! -f /etc/geek-abyss/status-api.env ]; then
    install -m 0644 "$SRC_DIR/status-api.env.example" /etc/geek-abyss/status-api.env
fi
install -m 0644 "$SRC_DIR/geek-abyss-status.service" /etc/systemd/system/geek-abyss-status.service
systemctl daemon-reload
systemctl enable --now geek-abyss-status
sleep 1
curl -fsS http://127.0.0.1:8787/health && echo "  <- status-api OK"

echo "== 3/3 cloudflared"
if ! command -v cloudflared >/dev/null; then
    install -d -m 0755 /usr/share/keyrings
    curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
    echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' \
        > /etc/apt/sources.list.d/cloudflared.list
    apt-get update -q
    apt-get install -y -q cloudflared
fi
cloudflared --version

echo
echo "Listo. Falta conectar el túnel con tu cuenta de Cloudflare (ver mensaje de Claude)."
