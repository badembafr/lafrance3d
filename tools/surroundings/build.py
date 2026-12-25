"""Surroundings of a district as simplified volumes, up to the edge of the LiDAR HD tile.
python3 -I tools/surroundings/build.py cache/pointclouds/<tile>.copc.laz <district id>
Run it after `npm run district:build`. Needs: pip install -r tools/requirements.txt
"""

import os
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parent.parent
tile, district = sys.argv[1], sys.argv[2]
env = {
    **os.environ,
    "PYTHONPATH": str(here),
    "LAFRANCE3D_TILE": os.path.abspath(tile),
    "LAFRANCE3D_ZONE": str(Path(os.environ.get("LAFRANCE3D_OUTPUT", root / "public/zones")) / district) + "/",
    "LAFRANCE3D_SURROUNDINGS_SURVEY": str(root / "zones" / district / "surroundings.json"),
    "LAFRANCE3D_TMP": os.environ.get("LAFRANCE3D_TMP", "/tmp/surroundings/"),
}
for step in sorted(here.glob("[1-9]-*.py")):
    print("-", step.stem, flush=True)
    subprocess.run([sys.executable, str(step)], check=True, env=env)
