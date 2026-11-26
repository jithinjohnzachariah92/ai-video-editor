"""Load a storyboard (by path or project name) and everything a render needs into one object."""
import json
from dataclasses import dataclass
from pathlib import Path

from ave.style_sheets import load_style
from ave.workspace_paths import MEDIA_HOME, OUTPUT_SIZES, PROJECTS, project_working_dir


@dataclass
class RenderJob:
    storyboard_path: Path
    project_dir: Path
    storyboard: dict
    style: dict
    name: str
    output_format: str
    fps: int
    source_dir: Path | None
    codec: str

    @property
    def size(self):
        return OUTPUT_SIZES[self.output_format]

    @property
    def working_dir(self):
        return project_working_dir(self.project_dir.name)

    @property
    def cache_dir(self):
        return self.working_dir / "render"

    @property
    def maps_dir(self):
        return self.working_dir / "maps"

    @property
    def segments_dir(self):
        return self.cache_dir / "seg"


def find_storyboard(arg):
    """Accepts a path to storyboard.json, a project folder, or a bare project name."""
    path = Path(arg).expanduser()
    if path.is_dir():
        path = path / "storyboard.json"
    if not path.exists():
        project = PROJECTS / arg
        path = project / "storyboard.json" if project.is_dir() else project
    if not path.exists():
        raise SystemExit(f"storyboard not found: {arg}")
    return path.resolve()


def load_render_job(arg):
    path = find_storyboard(arg)
    data = json.loads(path.read_text())
    output_format = data.get("format", "vertical")
    if output_format not in OUTPUT_SIZES:
        raise SystemExit(f"format must be one of {', '.join(OUTPUT_SIZES)} (got '{output_format}')")
    source_dir = data.get("source_dir")
    if source_dir:
        source_dir = Path(source_dir).expanduser()
        if not source_dir.is_absolute():
            source_dir = MEDIA_HOME / source_dir
    return RenderJob(storyboard_path=path, project_dir=path.parent, storyboard=data,
                     style=load_style(data.get("style")), name=data.get("name") or path.parent.name,
                     output_format=output_format, fps=int(data.get("fps", 30)), source_dir=source_dir,
                     codec=data.get("codec", "h264"))
