"""The creator's playbook: how they like their videos made, learned from working with them.

Lives in the media workspace (<AVE_HOME>/playbook/: house_style.md, long_form.md, shorts.md), not in
this repo: it is personal. The repo ships empty templates (templates/playbook/). The studio puts the
playbook into the agent's instructions on every turn; in a terminal session CLAUDE.md tells the agent
to read it first. See docs/agent/creator_playbook.md for how it is followed and updated.
"""
import shutil

from ave.workspace_paths import PLAYBOOK, REPO_ROOT

FILES = ("house_style.md", "long_form.md", "shorts.md")
TEMPLATES = REPO_ROOT / "templates" / "playbook"


def init_playbook(folder=PLAYBOOK, templates=TEMPLATES):
    """Copy the templates for any playbook file that doesn't exist yet. Never overwrites. Returns new files."""
    folder.mkdir(parents=True, exist_ok=True)
    created = []
    for name in FILES:
        target = folder / name
        if not target.exists():
            shutil.copyfile(templates / name, target)
            created.append(target)
    return created


def read_playbook(folder=PLAYBOOK):
    """All playbook files as one text (empty if there is no playbook yet)."""
    parts = [(folder / name).read_text() for name in FILES if (folder / name).exists()]
    return "\n\n".join(p.strip() for p in parts if p.strip())
