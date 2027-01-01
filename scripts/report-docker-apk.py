"""Summarize package declarations from an actual Alpine APK installed database.

This is inventory evidence, not a full SBOM or a license-compliance decision.
"""
import json
import pathlib
import sys
import unittest


def inventory(text):
    packages = []
    identities = set()
    for block in text.strip().split("\n\n"):
        if not block.strip():
            continue
        meta = {}
        for line in block.splitlines():
            if len(line) < 2 or line[1] != ":":
                raise ValueError("Malformed APK installed database")
            key, value = line[0], line[2:]
            # File ownership and dependency fields may legitimately repeat.
            if key not in {"P", "V", "A", "L", "o", "c", "U"}:
                continue
            if key in meta:
                raise ValueError("Repeated APK package metadata: " + key)
            meta[key] = value.strip()
        if not all(meta.get(k) for k in ("P", "V", "A")):
            raise ValueError("Missing APK package identity")
        identity = (meta["P"], meta["V"], meta["A"])
        if identity in identities:
            raise ValueError("Duplicate APK package identity")
        identities.add(identity)
        packages.append({
            "name": meta["P"], "version": meta["V"], "architecture": meta["A"],
            "declaredLicense": meta.get("L") or None, "origin": meta.get("o") or None,
            "buildCommit": meta.get("c") or None, "upstreamUrl": meta.get("U") or None,
        })
    if not packages:
        raise ValueError("Empty APK installed database")
    packages.sort(key=lambda p: (p["name"], p["version"], p["architecture"]))
    return {"scope": "Alpine installed package declarations; not a full image SBOM",
            "packages": packages,
            "missingDeclaredLicense": [p["name"] for p in packages if p["declaredLicense"] is None]}


def validate_runtime(report):
    names = {p["name"] for p in report["packages"]}
    if (not {"nginx", "musl"} <= names or {"nodejs", "npm"} & names
            or any(name.startswith("nginx-module-") for name in names)):
        raise ValueError("Unexpected slim runtime package inventory")


class InventoryTests(unittest.TestCase):
    def test_slim_runtime_rejects_optional_nginx_modules_and_build_tools(self):
        def fixture(*names):
            return {"packages": [{"name": n} for n in names]}
        validate_runtime(fixture("nginx", "musl"))
        for name in ("nginx-module-acme", "nginx-module-njs", "npm", "nodejs"):
            with self.assertRaises(ValueError):
                validate_runtime(fixture("nginx", "musl", name))


    def test_multiple_records_and_file_entries(self):
        actual = inventory("P:nginx\nV:1.30.5-r1\nA:x86_64\nL:BSD-2-Clause\no:nginx\nc:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\nU:https://nginx.org/\nF:etc\nR:nginx.conf\nF:usr\nR:nginx\n\nP:musl\nV:1\nA:x86_64\n")
        self.assertEqual([p["name"] for p in actual["packages"]], ["musl", "nginx"])
        self.assertEqual(actual["missingDeclaredLicense"], ["musl"])
        self.assertEqual(actual["packages"][1]["declaredLicense"], "BSD-2-Clause")
        self.assertEqual(actual["packages"][1]["buildCommit"], "a" * 40)
        self.assertEqual(actual["packages"][1]["upstreamUrl"], "https://nginx.org/")
        self.assertIsNone(actual["packages"][0]["buildCommit"])

    def test_rejects_empty_or_incomplete_or_duplicate_records(self):
        for text in ("", "P:nginx\nV:1", "P:x\nP:y\nV:1\nA:noarch",
                     "P:x\nV:1\nA:noarch\n\nP:x\nV:1\nA:noarch"):
            with self.subTest(text=text):
                with self.assertRaises(ValueError):
                    inventory(text)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    elif len(sys.argv) == 3:
        report = inventory(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
        validate_runtime(report)
        pathlib.Path(sys.argv[2]).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"Inventoried {len(report['packages'])} APK packages; "
              f"{len(report['missingDeclaredLicense'])} without declared license")
    else:
        raise SystemExit("Usage: report-docker-apk.py INSTALLED_DB OUTPUT_JSON")
