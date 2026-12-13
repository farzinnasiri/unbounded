"""Build on a public runner, then sign and distribute on the owner's Mac."""
import argparse
import base64
import contextlib
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import plistlib
import secrets
import shlex
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
CONFIG = Path.home() / ".config/unbounded/phone.json"
REPO = "farzinnasiri/unbounded"
PROFILES = {
    "development-device": ("Unbounded Dev", "com.oooflabs.unbounded.dev"),
    "internal": ("Unbounded Internal", "com.oooflabs.unbounded.internal"),
}


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def run(*args, data=None):
    # Keep certificate details, device identifiers and credentials out of logs.
    result = subprocess.run(args, cwd=ROOT, input=data, capture_output=True)
    # The first codesign after creating the temporary keychain can race the
    # macOS trust cache. Retry only that specific failure with the identical
    # identity, intermediate and options. Never relax verification.
    if args[:2] == ("codesign", "--force"):
        for delay in (0.4, 1.2):
            if not result.returncode or b"unable to build chain" not in result.stderr.lower():
                break
            print("Waiting for the local signing chain, then retrying codesign.", flush=True)
            time.sleep(delay)
            result = subprocess.run(args, cwd=ROOT, input=data, capture_output=True)
    if result.returncode and args[0] == "codesign":
        # Surface actionable, allowlisted diagnostics without logging the signing identity.
        error = result.stderr.decode(errors="replace").lower()
        reason = next((hint for hint in (
            "unable to build chain", "errsecinternalcomponent", "user interaction is not allowed",
            "no identity found", "resource fork", "bundle format", "ambiguous", "expired",
            "errseccs", "invalid signature", "no space left", "operation not permitted",
        ) if hint in error), "unspecified signing error")
        raise SystemExit(f"codesign {args[1]} failed on {Path(args[-1]).name} ({reason})")
    require(result.returncode == 0, f"{args[0]} {args[1]} failed (exit {result.returncode})")
    return result.stdout


def profile_for(profile):
    name, bundle_id = PROFILES[profile]
    rows = json.loads(run(
        "asc", "profiles", "list", "--name", name + " Ad Hoc", "--profile-state", "ACTIVE",
        "--profile-type", "IOS_APP_ADHOC", "--fields", "name,profileContent", "--output", "json",
    ))["data"]
    require(len(rows) == 1, f"Expected one active {name} Ad Hoc profile")
    raw = base64.b64decode(rows[0]["attributes"]["profileContent"])
    profile_data = plistlib.loads(run("security", "cms", "-D", data=raw))
    expires = profile_data["ExpirationDate"].replace(tzinfo=timezone.utc)
    require(expires > datetime.now(timezone.utc), "Provisioning profile has expired")
    entitlements = profile_data["Entitlements"]
    prefix = profile_data["ApplicationIdentifierPrefix"][0]
    app_id = f"{prefix}.{bundle_id}"
    require(entitlements["application-identifier"] == app_id, "Provisioning profile mismatch")
    require(entitlements["get-task-allow"] is False, "Expected ad hoc signing")
    require(len(profile_data["DeveloperCertificates"]) == 1, "Ambiguous signing certificates")
    require(len(profile_data["ProvisionedDevices"]) == 1, "Expected a single registered phone")
    # A provisioning profile allows a wildcard. The app claims just its own group.
    require(f"{prefix}.*" in entitlements["keychain-access-groups"], "Unexpected keychain group")
    claims = {
        "application-identifier": app_id,
        "com.apple.developer.team-identifier": entitlements["com.apple.developer.team-identifier"],
        "keychain-access-groups": [app_id],
        "get-task-allow": False,
    }
    # codesign accepts the SHA-1 fingerprint as an exact identity selector.
    identity = hashlib.sha1(profile_data["DeveloperCertificates"][0]).hexdigest().upper()
    return raw, claims, identity, profile_data["ProvisionedDevices"][0]


@contextlib.contextmanager
def signing_keychain(folder, config, identity):
    # The Command Line Tools alone may lack Apple's WWDR G3 intermediate.
    ca = run("curl", "-fsS", "--max-time", "30",
             "https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer")
    require(hashlib.sha256(ca).hexdigest() ==
            "dcf21878c77f4198e4b4614f03d696d89c66c66008d4244e1b99161aac91601f",
            "Unexpected Apple WWDR G3 certificate")
    intermediate = folder / "wwdr.cer"
    intermediate.write_bytes(ca)
    # macOS caches the last lookup path. Reusing the name across invocations
    # avoids a stale chain when two variants are signed back to back.
    keychain = CONFIG.parent / "signing.keychain-db"
    password = secrets.token_urlsafe(32)

    def private_command(*args):
        # Pass passwords over a pipe, never on a process command line.
        line = shlex.join(map(str, args))
        require("\n" not in line and "\r" not in line, "Invalid keychain argument")
        run("security", "-i", data=(line + "\n").encode())

    # codesign searches the user list for intermediates even with --keychain.
    # Serialize our own signers and remove only our temporary entry on exit.
    with CONFIG.open() as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        require(not os.path.lexists(keychain), "An existing signing keychain needs review")
        try:
            private_command("create-keychain", "-p", password, keychain)
            private_command("unlock-keychain", "-p", password, keychain)
            run("security", "import", intermediate, "-t", "cert", "-k", keychain)
            current = shlex.split(run("security", "list-keychains", "-d", "user").decode())
            if str(keychain) not in current:
                run("security", "list-keychains", "-d", "user", "-s", *current, keychain)
            private_command("import", config["identity"], "-f", "pkcs12", "-P",
                            Path(config["passwordFile"]).read_text().strip(),
                            "-T", "/usr/bin/codesign", "-x", "-k", keychain)
            private_command("set-key-partition-list", "-S", "apple-tool:,apple:",
                            "-s", "-k", password, keychain)
            identities = run("security", "find-identity", "-v", "-p", "codesigning", keychain)
            require(identity.encode() in identities, "No trusted identity matches the profile")
            yield ("codesign", "--force", "--timestamp=none", "--keychain", keychain, "-s", identity)
        finally:
            if keychain.exists():
                run("security", "delete-keychain", keychain)


def cloud_build(profile):
    commit = run("git", "rev-parse", "HEAD").decode().strip()
    run_id = os.environ.get("BUILD")
    if not run_id:
        require(run("git", "branch", "--show-current").strip() == b"main", "Build from main")
        repo = json.loads(run("gh", "repo", "view", "--json", "nameWithOwner,isPrivate"))
        require(repo == {"nameWithOwner": REPO, "isPrivate": False}, "Expected the public upstream repo")
        remote = run("gh", "api", f"repos/{REPO}/commits/main", "--jq", ".sha").decode().strip()
        require(commit == remote, "Push the commit to main before building")
        print(f"Dispatching {profile} for {commit[:10]} on GitHub.", flush=True)
        result = json.loads(run("rnd", "build", "--platform", "ios", "--profile", profile,
                                "--json", "--non-interactive"))
        run_id = str(result[0]["_githubRunId"])
    require(run_id.isdecimal(), "BUILD must be a GitHub run ID")
    print(f"Watching https://github.com/{REPO}/actions/runs/{run_id}", flush=True)
    watch = subprocess.run(["gh", "run", "watch", run_id, "--repo", REPO,
                            "--interval", "30", "--exit-status"], cwd=ROOT)
    require(watch.returncode == 0, "Cloud build failed. Inspect the selected run.")
    info = json.loads(run("gh", "api", f"repos/{REPO}/actions/runs/{run_id}"))
    require(info["event"] == "workflow_dispatch" and info["head_branch"] == "main"
            and info["path"] == ".github/workflows/eas-build.yml"
            and info["head_repository"]["full_name"] == REPO and info["head_sha"] == commit
            and info["conclusion"] == "success"
            and info["display_title"].startswith(f"ios {profile} build "),
            "Refusing to sign a different commit, workflow or profile")
    return run_id, commit


def download_app(run_id, folder, profile):
    run("gh", "run", "download", run_id, "--repo", REPO, "--name", "application-archive",
        "--dir", folder)
    payload = folder / "Payload"
    archives = list(folder.rglob("unsigned.app.tar.gz"))
    require(len(archives) == 1, "Expected a single unsigned iOS archive")
    with tarfile.open(archives[0]) as archive:
        require(all(item.isfile() or item.isdir() for item in archive), "Unexpected archive entry")
        archive.extractall(payload, filter="data")
    apps = list(payload.iterdir())
    require(len(apps) == 1 and apps[0].suffix == ".app", "Expected one app bundle")
    app = apps[0]
    info = plistlib.loads((app / "Info.plist").read_bytes())
    require(info["CFBundleIdentifier"] == PROFILES[profile][1]
            and info["CFBundleSupportedPlatforms"] == ["iPhoneOS"], "Wrong app or platform")
    require(not list(app.rglob("*.appex")) and not list(app.rglob("*.app"))
            and not list(app.rglob("*.mobileprovision")), "Unexpected nested app, extension or profile")
    schemes = {scheme for group in info.get("CFBundleURLTypes", [])
               for scheme in group.get("CFBundleURLSchemes", [])}
    if profile == "internal":
        require(not schemes.intersection({"unbounded-dev", "exp+unbounded"}),
                "Internal app must not intercept development links")
        require((app / "main.jsbundle").stat().st_size > 0, "Missing offline bundle")
    else:
        require("unbounded-dev" in schemes, "Missing development client link scheme")
    return app, info


def sign_app(app, folder, config, raw, claims, identity):
    (app / "embedded.mobileprovision").write_bytes(raw)
    entitlements = folder / "entitlements.plist"
    entitlements.write_bytes(plistlib.dumps(claims))
    with signing_keychain(folder, config, identity) as sign:
        # Sign nested code first. Only the app gets the profile's entitlements.
        nested = [path for path in app.rglob("*") if path.suffix in (".framework", ".dylib")]
        for item in sorted(nested, key=lambda p: len(p.parts), reverse=True):
            run(*sign, item)
        run(*sign, "--generate-entitlement-der", "--entitlements", entitlements, app)
        run("codesign", "--verify", "--deep", "--strict", app)
        actual = plistlib.loads(run("codesign", "-d", "--entitlements", "-", "--xml", app))
        require(actual == claims, "Signed entitlements differ from the requested entitlements")
    ipa = folder / "app.ipa"
    run("ditto", "-ck", "--norsrc", "--noextattr", "--keepParent", app.parent, ipa)
    run("asc", "distribute", "inspect", "--ipa", ipa, "--output", "json")
    return ipa


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=PROFILES, nargs="?")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    require(sys.platform == "darwin" and not os.getenv("CI"), "Run locally on macOS")
    require(args.check or args.profile, "Choose an iOS build profile")
    require(CONFIG.is_file() and not CONFIG.is_symlink() and CONFIG.stat().st_mode & 0o077 == 0
            and CONFIG.parent.stat().st_mode & 0o077 == 0,
            "Set up an owner-only phone.json as described in docs/PHONE.md")
    config = json.loads(CONFIG.read_text())
    for key in ("tokenFile", "identity", "passwordFile"):
        require(Path(config[key]).is_file(), f"Missing {key} in local signing setup")

    for profile in PROFILES if args.check else [args.profile]:
        raw, claims, identity, phone = profile_for(profile)
        run("node", "scripts/ios-install.mjs", "--check", data=phone.encode())
        with tempfile.TemporaryDirectory(prefix="unbounded-") as temp:
            folder = Path(temp)
            if args.check:
                probe = shutil.copyfile("/usr/bin/true", folder / "probe")
                with signing_keychain(folder, config, identity) as sign:
                    run(*sign, "--dryrun", probe)
                print(f"{PROFILES[profile][0]} signing and install access verified.")
                continue
            run_id, commit = cloud_build(profile)
            print(f"Resume this run from the same commit with BUILD={run_id}.", flush=True)
            app, info = download_app(run_id, folder, profile)
            ipa = sign_app(app, folder, config, raw, claims, identity)
            print("Verified the signed IPA. Publishing a private install link.", flush=True)
            metadata = {
                "name": info["CFBundleDisplayName"], "bundleId": info["CFBundleIdentifier"],
                "version": info["CFBundleShortVersionString"], "buildNumber": info["CFBundleVersion"],
                "profile": profile, "commit": commit, "repo": REPO, "runId": int(run_id),
            }
            result = subprocess.run(["node", "scripts/ios-install.mjs", str(ipa)], cwd=ROOT,
                                    input=json.dumps(metadata).encode())
            require(result.returncode == 0, "Private install failed")


if __name__ == "__main__":
    os.umask(0o077)
    for stop_signal in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(stop_signal, lambda *_: sys.exit(1))
    try:
        main()
    except (OSError, KeyError, ValueError, tarfile.TarError) as error:
        sys.exit(f"iOS build stopped ({type(error).__name__}). Check docs/PHONE.md.")
