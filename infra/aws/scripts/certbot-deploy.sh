#!/bin/sh
# Certbot deploy hook for the IP certificate served by QuickShip's Nginx.
set -eu
[ "${RENEWED_LINEAGE:-}" = /etc/letsencrypt/live/quickship-web ] || exit 0
dir=/etc/quickship/certs
umask 077
tmp=$(mktemp -d "$dir/.renew.XXXXXXXX")
trap 'rm -f "$tmp/chain" "$tmp/key" "$tmp/old-chain" "$tmp/old-key"; rmdir "$tmp"' EXIT
install -m 644 "$RENEWED_LINEAGE/fullchain.pem" "$tmp/chain"
install -m 600 "$RENEWED_LINEAGE/privkey.pem" "$tmp/key"
cp -p "$dir/fullchain.pem" "$tmp/old-chain"
cp -p "$dir/privkey.pem" "$tmp/old-key"
mv "$tmp/chain" "$dir/fullchain.pem"
mv "$tmp/key" "$dir/privkey.pem"
if ! docker exec aws-nginx-1 nginx -t || ! docker exec aws-nginx-1 nginx -s reload; then
    mv "$tmp/old-chain" "$dir/fullchain.pem"
    mv "$tmp/old-key" "$dir/privkey.pem"
    exit 1
fi
