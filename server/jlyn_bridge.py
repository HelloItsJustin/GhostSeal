from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from JlynStarAlgo import hash_password, jlyn_star_decrypt, jlyn_star_encrypt, verify_password  # noqa: E402


def main() -> None:
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    payload = json.loads(sys.stdin.read() or "{}")

    if action == "encrypt":
        result = jlyn_star_encrypt(payload.get("plaintext", ""))
        print(json.dumps({"encryptedData": result}))
        return

    if action == "decrypt":
        plaintext = jlyn_star_decrypt(payload.get("encryptedData", {}))
        print(json.dumps({"plaintext": plaintext}))
        return

    if action == "hash_password":
        print(json.dumps({"hash": hash_password(payload.get("password", ""))}))
        return

    if action == "verify_password":
        ok = verify_password(payload.get("password", ""), payload.get("storedHash", ""))
        print(json.dumps({"ok": ok}))
        return

    raise SystemExit(f"Unknown Jlyn bridge action: {action}")


if __name__ == "__main__":
    main()
