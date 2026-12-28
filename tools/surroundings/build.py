"""One square kilometer as simplified volumes, seen around the districts that are rebuilt in detail. Run it with `npm run surroundings`.
Needs: pip install -r tools/requirements.txt
"""

import os
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
tile, tmp, output = (os.path.abspath(a) for a in sys.argv[1:4])
env = {**os.environ, "PYTHONPATH": str(here), "LAFRANCE3D_TILE": tile, "LAFRANCE3D_TMP": tmp + "/", "LAFRANCE3D_OUTPUT_TILE": output + "/"}
for step in sorted(here.glob("[1-9]-*.py")):
    print("-", step.stem, flush=True)
    subprocess.run([sys.executable, str(step)], check=True, env=env)
