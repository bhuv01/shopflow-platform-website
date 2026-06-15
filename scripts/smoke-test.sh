#!/usr/bin/env bash
# End-to-end smoke test against the local gateway.
set -euo pipefail
BASE="${BASE:-http://localhost:8080}"
echo "1) list products"; curl -fsS "$BASE/api/v1/products" | head -c 300; echo
echo "2) add to cart";   curl -fsS -XPUT "$BASE/api/v1/cart/user-1/items/1" -H 'content-type: application/json' -d '{"quantity":2}'; echo
echo "3) view cart";     curl -fsS "$BASE/api/v1/cart/user-1"; echo
echo "4) place order";   curl -fsS -XPOST "$BASE/api/v1/orders" -H 'content-type: application/json' -d '{"userId":"user-1"}'; echo
echo "OK"
