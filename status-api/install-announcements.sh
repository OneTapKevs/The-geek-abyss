#!/usr/bin/env bash
# Conecta el bot de Discord de solo lectura al monitor de estado.
#   - Pide el token del bot de forma oculta (no se ve al escribir ni queda en el historial).
#   - Busca el canal de anuncios del servidor y guarda su ID.
#   - Guarda todo en /etc/geek-abyss/discord.env (solo root puede leerlo).
#   - Instala el status_server.py nuevo y reinicia el servicio.
# Uso: sudo bash install-announcements.sh
set -euo pipefail

GUILD_ID="478777854457544714"          # servidor "The abyss"
HERE="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE=/etc/geek-abyss/discord.env

if [[ $EUID -ne 0 ]]; then
    echo "Ejecuta con sudo: sudo bash $0" >&2
    exit 1
fi

read -r -s -p "Pega el token del bot de Discord y pulsa Enter (no se verá): " TOKEN
echo
if [[ -z "$TOKEN" ]]; then
    echo "No se recibió ningún token." >&2
    exit 1
fi

echo "Buscando el canal de anuncios..."
CHANNEL_ID="$(DISCORD_TOKEN="$TOKEN" GUILD_ID="$GUILD_ID" python3 - <<'PY'
import json, os, sys, urllib.request, urllib.error
req = urllib.request.Request(
    f"https://discord.com/api/v10/guilds/{os.environ['GUILD_ID']}/channels",
    headers={"Authorization": "Bot " + os.environ["DISCORD_TOKEN"],
             "User-Agent": "DiscordBot (https://geek-abyss.com, 1.0)"})
try:
    channels = json.load(urllib.request.urlopen(req, timeout=10))
except urllib.error.HTTPError as e:
    sys.exit(f"Discord respondió {e.code}: revisa el token y que el bot esté en el servidor.")
found = [c for c in channels if c.get("type") in (0, 5) and "anuncios" in c.get("name", "").lower()]
if not found:
    sys.exit("No encontré un canal con 'anuncios' en el nombre que el bot pueda ver.")
c = found[0]
print(f"Canal encontrado: #{c['name']} ({c['id']})", file=sys.stderr)
print(c["id"])
PY
)"

install -d -m 0755 /etc/geek-abyss
umask 077
printf 'DISCORD_BOT_TOKEN=%s\nANNOUNCE_CHANNEL_ID=%s\nANNOUNCE_LIMIT=10\nANNOUNCE_CACHE_SECONDS=60\n' \
    "$TOKEN" "$CHANNEL_ID" > "$ENV_FILE"
chmod 600 "$ENV_FILE"
chown root:root "$ENV_FILE"
unset TOKEN

install -m 0644 "$HERE/status_server.py" /opt/geek-abyss/status-api/status_server.py
install -m 0644 "$HERE/geek-abyss-status.service" /etc/systemd/system/geek-abyss-status.service
systemctl daemon-reload
systemctl restart geek-abyss-status
sleep 2

if curl -fsS http://127.0.0.1:8787/announcements | python3 -c 'import json,sys; d=json.load(sys.stdin); print("Anuncios leídos:", len(d.get("messages", [])), "| error:", d.get("error"))'; then
    echo "Listo. El token quedó solo en $ENV_FILE."
else
    echo "El servicio no respondió; revisa: journalctl -u geek-abyss-status -n 30" >&2
    exit 1
fi
