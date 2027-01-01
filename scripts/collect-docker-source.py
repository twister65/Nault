"""Collect candidate source inputs, not a certification of corresponding source.

Never execute an APKBUILD or any downloaded file. Only fetch exact recipes
and SHA-512-listed inputs from Alpine distfiles plus tracked packaging files
from exact aports commits. Never execute package scripts.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import shutil
import os
import tempfile
import unittest
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, Request

APORTS = "https://raw.githubusercontent.com/alpinelinux/aports"
DISTFILES = "https://distfiles.alpinelinux.org/distfiles"
CONTENTS = "https://api.github.com/repos/alpinelinux/aports/contents"
SAFE_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._+~@-]*\Z")
SHA = re.compile(r"[a-f0-9]{40}\Z")
LIMIT = 512 * 1024 * 1024


def source_candidates(packages):
    candidates = {}
    for package in packages:
        # Collect permissive origins as well, to find their original notices.
        # nginx.org's official APK is not from aports; review separately.
        if package["name"] == "nginx" and not package.get("buildCommit"):
            continue
        key = (package.get("origin"), package["version"], package.get("buildCommit"))
        candidates.setdefault(key, []).append(package["name"])
    return sorted(candidates.items(), key=lambda item: str(item[0]))


def recipe_inputs(text, origin, version):
    if not SAFE_NAME.fullmatch(origin or ""):
        raise ValueError("Invalid origin")
    expected = version.rsplit("-r", 1)
    if len(expected) != 2:
        raise ValueError("Invalid version")
    for field, value in zip(("pkgver", "pkgrel"), expected):
        if not re.search(r"^" + field + "=" + re.escape(value) + r"$", text, re.M):
            raise ValueError("Recipe version does not match installed package")
    if not re.search(r"^pkgname=" + re.escape(origin) + r"$", text, re.M):
        raise ValueError("Recipe origin does not match installed package")
    blocks = re.findall(r'^sha512sums="([^"]*)"', text, re.M)
    if not blocks and origin == "alpine-base" and not re.search(r"^\s*source[+]?=", text, re.M):
        # The Alpine base metapackage generates the release files in APKBUILD.
        return {}
    if len(blocks) != 1:
        raise ValueError("Missing or ambiguous SHA-512 list")
    result = {}
    for line in blocks[0].strip().splitlines():
        fields = line.split()
        if len(fields) != 2:
            raise ValueError("Invalid SHA-512 entry")
        digest, name = fields
        if not re.fullmatch(r"[a-f0-9]{128}", digest) or not SAFE_NAME.fullmatch(name) or name in result or name == "APKBUILD":
            raise ValueError("Unsafe or duplicate SHA-512 entry")
        result[name] = digest
    if not result:
        raise ValueError("Empty SHA-512 list")
    return result


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def download(url, target, expected=None):
    """False only on HTTP 404. Reject redirects, excessive size and mismatches."""
    opener = build_opener(NoRedirect())
    try:
        headers = {"User-Agent": "Nault-source-review/1"}
        # The workflow token is read-only and used only for the public contents API.
        if url.startswith(CONTENTS + "/") and os.environ.get("APORTS_API_TOKEN"):
            headers["Authorization"] = "Bearer " + os.environ["APORTS_API_TOKEN"]
        response = opener.open(Request(url, headers=headers), timeout=30)
    except HTTPError as e:
        if e.code == 404:
            return False
        raise
    digest = hashlib.sha512()
    size = 0
    with response, tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as f:
        temp = Path(f.name)
        try:
            while chunk := response.read(1024 * 1024):
                size += len(chunk)
                if size > (LIMIT if expected else 1024 * 1024):
                    raise ValueError("Download exceeds size limit")
                digest.update(chunk)
                f.write(chunk)
            if expected and digest.hexdigest() != expected:
                raise ValueError("SHA-512 mismatch")
            f.close()
            temp.replace(target)
        finally:
            temp.unlink(missing_ok=True)
    return True


def git_blob_sha(path):
    data = path.read_bytes()
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def collect_packaging(folder, origin, section, commit, base, fetch):
    """Retain the complete tracked recipe directory, including install/triggers.

    Use exact commit contents, verify each Git blob identity, and reject
    unsupported entries rather than silently ignoring them.
    """
    packaging = folder / "packaging"
    packaging.mkdir()
    records = []
    def walk(relative="", depth=0):
        if depth > 8:
            raise ValueError("Packaging directory exceeds depth limit")
        prefix = f"{section}/{origin}" + ("/" + relative if relative else "")
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            listing = Path(temp) / "listing.json"
            if not fetch(f"{CONTENTS}/{prefix}?ref={commit}", listing):
                raise ValueError("Exact packaging directory not found")
            entries = json.loads(listing.read_text())
        if not isinstance(entries, list) or not entries or len(entries) >= 1000:
            raise ValueError("Invalid or truncated packaging directory listing")
        seen = set()
        for entry in entries:
            name = entry.get("name", "")
            if not SAFE_NAME.fullmatch(name) or name in seen or entry.get("path") != f"{prefix}/{name}":
                raise ValueError("Invalid packaging path")
            seen.add(name)
            rel = f"{relative}/{name}" if relative else name
            target = packaging / rel
            if entry.get("type") == "dir":
                target.mkdir()
                walk(rel, depth + 1)
            elif entry.get("type") == "file":
                digest = entry.get("sha", "")
                if not SHA.fullmatch(digest):
                    raise ValueError("Invalid packaging blob identity")
                if not fetch(f"{base}/{rel}", target):
                    raise ValueError("Missing tracked packaging file: " + rel)
                if git_blob_sha(target) != digest:
                    target.unlink(missing_ok=True)
                    raise ValueError("Packaging Git blob mismatch: " + rel)
                records.append({"name": rel, "gitBlobSha1": digest,
                                "sha256": hashlib.sha256(target.read_bytes()).hexdigest()})
            else:
                raise ValueError("Unsupported packaging entry: " + rel)
    walk()
    if not (packaging / "APKBUILD").is_file() or (packaging / "APKBUILD").read_bytes() != (folder / "APKBUILD").read_bytes():
        raise ValueError("Packaging APKBUILD disagrees with source recipe")
    return sorted(records, key=lambda x: x["name"])

def collect_one(item, output, release, fetch=download):
    (origin, version, commit), packages = item
    report = {"origin": origin, "version": version, "buildCommit": commit,
              "packages": packages, "inputs": [], "packagingFiles": [], "gaps": []}
    try:
        if not SAFE_NAME.fullmatch(origin or "") or not SAFE_NAME.fullmatch(version) or not SHA.fullmatch(commit or ""):
            raise ValueError("Missing or unsafe source identity")
        folder = output / (origin + "-" + version + "-" + commit)
        folder.mkdir()
        for section in ("main", "community", "testing"):
            base = f"{APORTS}/{commit}/{section}/{origin}"
            if fetch(base + "/APKBUILD", folder / "APKBUILD"):
                break
        else:
            raise ValueError("Exact APKBUILD not found")
        recipe = folder / "APKBUILD"
        report["recipe"] = base + "/APKBUILD"
        report["recipeSha256"] = hashlib.sha256(recipe.read_bytes()).hexdigest()
        inputs = recipe_inputs(recipe.read_text(), origin, version)
        try:
            report["packagingFiles"] = collect_packaging(folder, origin, section, commit, base, fetch)
        except (OSError, ValueError, TypeError, KeyError) as e:
            report["gaps"].append({"reason": "Packaging directory: " + str(e)})
        for name, digest in inputs.items():
            try:
                local = base + "/" + name
                mirror = f"{DISTFILES}/v{release}/{name}"
                tracked = folder / "packaging" / name
                if tracked.is_file():
                    if hashlib.sha512(tracked.read_bytes()).hexdigest() != digest:
                        raise ValueError("Tracked packaging file SHA-512 mismatch")
                    shutil.copyfile(tracked, folder / name)
                    location = local
                elif fetch(local, folder / name, digest):
                    location = local
                elif fetch(mirror, folder / name, digest):
                    location = mirror
                else:
                    raise ValueError("Source input not available on exact recipe path or release distfiles")
                report["inputs"].append({"name": name, "sha512": digest, "url": location})
            except (OSError, ValueError) as e:
                report["gaps"].append({"file": name, "reason": str(e)})
    except (OSError, ValueError) as e:
        report["gaps"].append({"reason": str(e)})
    report["status"] = "incomplete" if report["gaps"] else "inputs-verified"
    return report


class SourceTests(unittest.TestCase):
    def test_exact_identity_and_hashes(self):
        content = b"example source"
        digest = hashlib.sha512(content).hexdigest()
        recipe = f'pkgname=busybox\npkgver=1.2\npkgrel=3\nsha512sums="\n{digest}  x.tar.gz\n"\n'
        self.assertEqual(recipe_inputs(recipe, "busybox", "1.2-r3"), {"x.tar.gz": digest})
        for invalid in (recipe.replace("x.tar.gz", "../x"), recipe.replace("pkgrel=3", "pkgrel=4"),
                        recipe.replace(digest, "SKIP"), recipe.replace("busybox", "other")):
            with self.assertRaises(ValueError):
                recipe_inputs(invalid, "busybox", "1.2-r3")
        with tempfile.TemporaryDirectory() as temp:
            def fixture(url, target, expected=None):
                if url.startswith(CONTENTS):
                    raw = recipe.encode()
                    blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
                    target.write_text(json.dumps([{"name": "APKBUILD", "path": "main/busybox/APKBUILD", "type": "file", "sha": blob}]))
                    return True
                if url.endswith("/APKBUILD"):
                    target.write_text(recipe)
                    return True
                if url.startswith(DISTFILES):
                    self.assertEqual(expected, digest)
                    target.write_bytes(content)
                    return True
                return False
            item = (("busybox", "1.2-r3", "a" * 40), ["busybox"])
            report = collect_one(item, Path(temp), "3.24", fixture)
            self.assertEqual(report["status"], "inputs-verified")
            self.assertEqual(report["inputs"][0]["sha512"], digest)
            self.assertEqual(report["packagingFiles"][0]["name"], "APKBUILD")
        with tempfile.TemporaryDirectory() as temp:
            report = collect_one((("busybox", "1.2-r3", None), ["busybox"]), Path(temp), "3.24", fixture)
            self.assertEqual(report["status"], "incomplete")

    def test_packaging_rejects_bad_blob_and_path(self):
        for name, path in (("APKBUILD", "main/busybox/APKBUILD"),
                           ("../bad", "main/busybox/../bad")):
            with tempfile.TemporaryDirectory() as temp:
                folder = Path(temp)
                (folder / "APKBUILD").write_text("recipe")
                def fixture(url, target, expected=None):
                    if url.startswith(CONTENTS):
                        target.write_text(json.dumps([{"name": name, "path": path, "type": "file", "sha": "a" * 40}]))
                    else:
                        target.write_text("bad blob")
                    return True
                with self.assertRaises(ValueError):
                    collect_packaging(folder, "busybox", "main", "b"*40, APORTS, fixture)
                self.assertFalse((folder / "packaging" / "APKBUILD").exists())

    def test_download_rejects_bad_hash_without_retaining_bytes(self):
        import io
        from unittest.mock import patch
        content = b"fixture"
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "source.tar"
            with patch(__name__ + ".build_opener") as opener:
                opener.return_value.open.return_value = io.BytesIO(content)
                with self.assertRaisesRegex(ValueError, "SHA-512 mismatch"):
                    download("https://example.invalid", path, "0" * 128)
                self.assertEqual(list(Path(temp).iterdir()), [])
                opener.return_value.open.return_value = io.BytesIO(content)
                self.assertTrue(download("https://example.invalid", path, hashlib.sha512(content).hexdigest()))
                self.assertEqual(path.read_bytes(), content)

    def test_candidates_deduplicated_and_dual_licenses_retained(self):
        p = {"name": "a", "origin": "a", "version": "1-r0", "buildCommit": "a"*40, "declaredLicense": "MIT OR GPL-2.0-only"}
        self.assertEqual(source_candidates([p, dict(p, name="b")])[0][1], ["a", "b"])
        self.assertEqual(len(source_candidates([dict(p, declaredLicense="MIT")])), 1)
        self.assertEqual(source_candidates([dict(p, name="nginx", buildCommit=None)]), [])

    def test_recipe_only_alpine_base(self):
        self.assertEqual(recipe_inputs("pkgname=alpine-base\npkgver=3.24.2\npkgrel=0\n", "alpine-base", "3.24.2-r0"), {})
        with self.assertRaises(ValueError):
            recipe_inputs("pkgname=alpine-base\npkgver=3.24.2\npkgrel=0\nsource=x\n", "alpine-base", "3.24.2-r0")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inventory", type=Path)
    parser.add_argument("alpine_release", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    version = args.alpine_release.read_text().strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise SystemExit("Unexpected Alpine release")
    release = version.rsplit(".", 1)[0]
    packages = json.loads(args.inventory.read_text())["packages"]
    candidates = source_candidates(packages)
    if not candidates:
        raise SystemExit("No source-review candidates")
    args.output.mkdir()
    with ThreadPoolExecutor(max_workers=4) as executor:
        reports = list(executor.map(lambda x: collect_one(x, args.output, release), candidates))
    summary = {"scope": "SHA-512-listed inputs and tracked aports packaging files; not a complete corresponding-source or notice review",
               "alpineRelease": version, "candidates": reports,
               "nonAportsPackages": [p for p in packages if p["name"] == "nginx" and not p.get("buildCommit")]}
    (args.output / "source-review.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(f"Source input review: {sum(x['status'] == 'inputs-verified' for x in reports)}/{len(reports)} candidates verified; inspect source-review.json for gaps")


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    else:
        main()
