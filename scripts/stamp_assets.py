"""Add a version code to the site's script and style links, just before publishing.

GitHub Pages lets browsers keep each file for 10 minutes, one file at a time, so after an update a
player could get the new page with old code. With a code made from each file's contents in its link,
a changed file has a new address and is always fetched. The deploy workflow runs this on its own copy
of site/; the files in the repo stay unstamped.

    python scripts/stamp_assets.py [site folder]
"""
import hashlib
import re
import sys
from pathlib import Path


def code(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:10]


def stamp(site: Path) -> dict[str, str]:
    """Stamp every link and return {file: code}. Safe to run twice."""
    codes: dict[str, str] = {}

    def replace_links(source: Path, pattern: str) -> None:
        def add(m: re.Match) -> str:
            target = (source.parent / m["path"]).resolve()
            name = target.relative_to(site.resolve()).as_posix()
            codes[name] = code(target)
            return f'{m["before"]}{m["path"]}?v={codes[name]}{m["after"]}'
        text = source.read_text(encoding="utf-8")
        source.write_text(re.sub(pattern, add, text), encoding="utf-8")

    # app.js imports the others, so it is stamped first and its own code covers theirs
    replace_links(site / "js/app.js", r'(?P<before>from ")(?P<path>\./[\w-]+\.js)(?:\?v=\w+)?(?P<after>")')
    replace_links(site / "index.html",
                  r'(?P<before>(?:src|href)=")(?P<path>(?:js|css)/[\w-]+\.(?:js|css))(?:\?v=\w+)?(?P<after>")')
    return codes


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "site"
    for name, value in stamp(folder).items():
        print(f"stamped    {name} {value}")
