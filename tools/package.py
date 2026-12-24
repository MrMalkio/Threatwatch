"""Make a deterministic unsigned archive in a separate staging directory."""
import hashlib
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1])
with zipfile.ZipFile(target, "x") as archive:
    for path in [root/"manifest.json", root/"LICENSE", *sorted((root/"src").rglob("*"))]:
        if path.is_symlink():
            raise ValueError("Unexpected symbolic link")
        if not path.is_file() or path.suffix not in {".html", ".js", ".css", ".LICENSE"} and path.name not in {"manifest.json","LICENSE"}:
            continue
        member = zipfile.ZipInfo(path.relative_to(root).as_posix())
        member.external_attr = 0o100644 << 16
        archive.writestr(member, path.read_bytes())
print(hashlib.sha256(target.read_bytes()).hexdigest())
