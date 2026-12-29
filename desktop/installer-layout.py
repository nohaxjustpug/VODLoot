"""Prepare and check the Mac disk image without driving the user's Finder."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile

# Build-only pure Python wheels, imported straight from their verified archives.
# See https://pypi.org/project/ds-store/ and https://pypi.org/project/mac-alias/.
tools = Path(__file__).resolve().parents[1] / ".tools" / "installer"
wheels = [
    ("ds_store-1.3.4-py3-none-any.whl",
     "48/9d/ced6d5b2d74d6b30e8afbb384fe7425e521ce963053a72984865aa6a326c",
     "6d8ae662921846c96b03c244a92aab19a5b4fb3d9cada118fc83cace9250f049"),
    ("mac_alias-2.2.4-py3-none-any.whl",
     "ef/5f/27dfff0e5ae012b4ddcf9db0357f64d51213b881dcef7d9acdedbf5ba42b",
     "c20f95f75d7f966dd8ea2f84c317d4ff4abee0db9cc8a13b454891c15aa04226"),
]

def load_tools(fetch):
    for name, folder, digest in wheels:
        target = tools / name
        if fetch and not target.exists():
            tools.mkdir(mode=0o700, parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=tools) as candidate:
                subprocess.run(["/usr/bin/curl", "-q", "--fail", "--silent", "--show-error",
                                "--max-time", "60", "--proto", "=https",
                                f"https://files.pythonhosted.org/packages/{folder}/{name}"],
                               stdout=candidate, check=True)
                candidate.seek(0)
                if hashlib.sha256(candidate.read()).hexdigest() != digest:
                    raise SystemExit(f"Unexpected checksum for {name}")
                os.link(candidate.name, target)
        if not target.exists():
            raise SystemExit("Run python3 -I -B desktop/installer-layout.py setup first.")
        if target.is_symlink() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            raise SystemExit(f"Unexpected installer dependency {name}")
        sys.path.insert(0, str(target))

if sys.version_info < (3, 11):
    raise SystemExit("Mac packaging requires Python 3.11 or later.")
load_tools(sys.argv[1:] == ["setup"])
from ds_store import DSStore
from mac_alias import Alias

if sys.argv[1:] in (["setup"], ["check"]):
    print("Mac installer layout tools verified.")
    sys.exit(0)
if len(sys.argv) != 3 or sys.argv[1] not in ("write", "verify"):
    raise SystemExit("Expected write or verify followed by a mounted image path.")

mount = Path(sys.argv[2]).resolve(strict=True)
layout = mount / ".DS_Store"
background = mount / ".background.tiff"
if not mount.is_mount() or (mount / "Applications").readlink() != Path("/Applications"):
    raise SystemExit("Expected a mounted drag-to-Applications image.")

positions = {"VODLoot.app": (165, 191), "Applications": (495, 191)}
bounds = "{{240, 160}, {660, 420}}"
if sys.argv[1] == "write":
    if layout.exists() or layout.is_symlink():
        raise SystemExit("Refusing to replace existing window settings.")
    alias = Alias.for_file(str(background))
    # Preserve the HFS file ID. Never include private build directories in the alias.
    alias.volume.posix_path = "/Volumes/VODLoot"
    alias.target.folder_name = "VODLoot"
    with DSStore.open(str(layout), "w+") as store:
        store["."]["vSrn"] = (b"long", 1)
        store["."]["icvl"] = (b"type", b"icnv")
        store["."]["bwsp"] = {
            "WindowBounds": bounds,
            "ShowSidebar": False, "ShowStatusBar": False,
            "ShowToolbar": False, "ShowPathbar": False,
            "ContainerShowSidebar": False, "SidebarWidth": 0,
        }
        store["."]["icvp"] = {
            "viewOptionsVersion": 1, "backgroundType": 2,
            "backgroundImageAlias": alias.to_bytes(), "iconSize": 110.0,
            "textSize": 14.0, "showIconPreview": True, "showItemInfo": False,
            "labelOnBottom": True, "arrangeBy": "none", "gridSpacing": 100.0,
            "gridOffsetX": 0.0, "gridOffsetY": 0.0,
            "scrollPositionX": 0.0, "scrollPositionY": 0.0,
        }
        for item, point in positions.items():
            store[item]["Iloc"] = point

with DSStore.open(str(layout), "r") as store:
    if store["."]["bwsp"]["WindowBounds"] != bounds:
        raise SystemExit("Invalid installer window dimensions.")
    for item, point in positions.items():
        if store[item]["Iloc"] != point:
            raise SystemExit(f"Invalid installer position for {item}")
    alias = Alias.from_bytes(store["."]["icvp"]["backgroundImageAlias"])
    if (alias.target.cnid != background.stat().st_ino
            or alias.target.posix_path != "/.background.tiff"
            or alias.volume.posix_path != "/Volumes/VODLoot"):
        raise SystemExit("Installer artwork no longer matches the mounted image.")
    if b"/Users/" in layout.read_bytes():
        raise SystemExit("Unexpected local user path in the installer metadata.")
print("Verified VODLoot icon locations, window bounds and background alias.")
