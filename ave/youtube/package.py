"""A video's YouTube package: projects/<name>/package.json, written by the agent through `ave package`,
reviewed and approved by the creator in the studio, and turned into the exact upload metadata here,
so the rules live in one place (the studio's uploader asks `ave package --final` for the result).

  {"title": "I took my family to London for the Christmas lights",       <= 100 characters
   "description": "... {{chapters}} ... Full route: {{link:london_christmas_lights}} ...",
   "tags": ["london christmas lights", "family vlog", ...],               <= 500 characters in total
   "category": "19",                         YouTube category id (see CATEGORIES)
   "language": "en",                         language of title and description
   "audio_language": "ml",                   language spoken in the video
   "made_for_kids": false,                   required: YouTube asks every upload
   "synthetic_media": false,                 required: realistic altered or AI-made people/places/events?
   "thumbnail": "thumbnails/thumb_2.jpg",    chosen image, relative to the project folder (or null)
   "for_render": "20261127T181315Z-1b4e"}    the final render this package was written for

Placeholders in the description: {{chapters}} = the render's chapter list (export/<name>.chapters.txt);
{{link:<project>}} = that project's YouTube link, known once it has been uploaded.
Uploads are always private: there is deliberately no privacy field.
"""
import json
import os
import re
from pathlib import Path

from ave.workspace_paths import EXPORT

TITLE_MAX = 100
DESCRIPTION_MAX_BYTES = 5000
TAGS_MAX_CHARS = 500
THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024
CATEGORIES = {
    "1": "Film & Animation", "2": "Autos & Vehicles", "10": "Music", "15": "Pets & Animals", "17": "Sports",
    "19": "Travel & Events", "20": "Gaming", "22": "People & Blogs", "23": "Comedy", "24": "Entertainment",
    "25": "News & Politics", "26": "Howto & Style", "27": "Education", "28": "Science & Technology",
    "29": "Nonprofits & Activism",
}
LANGUAGE = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$")
PLACEHOLDER = re.compile(r"\{\{\s*(chapters|link:([A-Za-z0-9][A-Za-z0-9._-]*))\s*\}\}")
ANY_PLACEHOLDER = re.compile(r"\{\{[^}]*\}\}")
REQUIRED = ("title", "description", "tags", "category", "language", "made_for_kids", "synthetic_media", "for_render")


def package_path(project_dir):
    return Path(project_dir) / "package.json"


def tags_length(tags):
    """How YouTube counts the 500: tags joined by commas, a tag with a space counts its quotes too."""
    return sum(len(t) + (2 if " " in t else 0) for t in tags) + max(0, len(tags) - 1)


def problems(package, project_dir):
    """Everything wrong with a package, as plain sentences (empty list = valid)."""
    found = []
    missing = [k for k in REQUIRED if k not in package]
    if missing:
        return [f"missing {', '.join(missing)}"]
    title, description, tags = package["title"], package["description"], package["tags"]
    if not isinstance(title, str) or not title.strip():
        found.append("title is empty")
    elif len(title) > TITLE_MAX:
        found.append(f"title is {len(title)} characters (YouTube allows {TITLE_MAX})")
    if not isinstance(description, str):
        found.append("description must be text")
    for field, value in (("title", title), ("description", description)):
        if isinstance(value, str) and ("<" in value or ">" in value):
            found.append(f"{field} can't contain < or > (YouTube rejects them)")
    if isinstance(description, str):
        unknown = [m for m in ANY_PLACEHOLDER.findall(description) if not PLACEHOLDER.fullmatch(m)]
        if unknown:
            found.append(f"unknown placeholder(s): {', '.join(unknown)} (use {{{{chapters}}}} or {{{{link:<project>}}}})")
        if len(description.encode("utf-8")) > DESCRIPTION_MAX_BYTES - 600:   # room for chapters and links
            found.append(f"description is too long ({len(description.encode('utf-8'))} bytes; keep it under "
                         f"{DESCRIPTION_MAX_BYTES - 600} so chapters and links fit in YouTube's {DESCRIPTION_MAX_BYTES})")
    if not isinstance(tags, list) or not all(isinstance(t, str) and t.strip() for t in tags):
        found.append("tags must be a list of non-empty strings")
    elif any("<" in t or ">" in t or "," in t for t in tags):
        found.append("tags can't contain <, > or commas")
    elif tags_length(tags) > TAGS_MAX_CHARS:
        found.append(f"tags add up to {tags_length(tags)} characters (YouTube allows {TAGS_MAX_CHARS})")
    if str(package["category"]) not in CATEGORIES:
        found.append(f"category must be one of {', '.join(f'{k} {v}' for k, v in CATEGORIES.items())}")
    for field in ("language", "audio_language"):
        if package.get(field) is not None and not LANGUAGE.match(str(package[field])):
            found.append(f"{field} must be a language code like en or ml")
    for field in ("made_for_kids", "synthetic_media"):
        if not isinstance(package[field], bool):
            found.append(f"{field} must be true or false (YouTube asks for it on every upload)")
    thumbnail = package.get("thumbnail")
    if thumbnail:
        path = (Path(project_dir) / thumbnail).resolve()
        if Path(project_dir).resolve() not in path.parents:
            found.append("thumbnail must be inside the project folder")
        elif not path.exists():
            found.append(f"thumbnail {thumbnail} doesn't exist")
        elif path.suffix.lower() not in (".jpg", ".jpeg", ".png"):
            found.append("thumbnail must be a JPG or PNG")
        elif path.stat().st_size > THUMBNAIL_MAX_BYTES:
            found.append("thumbnail is over YouTube's 2 MB limit")
    return found


def save_package(project_dir, package):
    """Validate and write package.json atomically; SystemExit listing every problem."""
    found = problems(package, project_dir)
    if found:
        raise SystemExit("package not saved:\n- " + "\n- ".join(found))
    clean = {**package, "category": str(package["category"]),
             "tags": [t.strip() for t in package["tags"]], "title": package["title"].strip()}
    path = package_path(project_dir)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(clean, indent=1, ensure_ascii=False))
    os.replace(tmp, path)
    return path


def load_package(project_dir):
    path = package_path(project_dir)
    if not path.exists():
        raise SystemExit(f"no package yet for {Path(project_dir).name}: the agent writes one with `ave package`")
    return json.loads(path.read_text())


def linked_projects(package):
    return sorted({m.group(2) for m in PLACEHOLDER.finditer(package.get("description", "")) if m.group(2)})


def final_metadata(project_dir, package, links, chapters_text=None, export_dir=EXPORT):
    """The upload request body (snippet + status) and the thumbnail path, or SystemExit with what's missing.
    `links` = {project: url} for projects already on YouTube."""
    found = problems(package, project_dir)
    name = Path(project_dir).name
    if chapters_text is None:
        sidecar = Path(export_dir) / f"{name}.chapters.txt"
        chapters_text = sidecar.read_text().strip() if sidecar.exists() else ""
    missing_links = [p for p in linked_projects(package) if not links.get(p)]
    if missing_links:
        found.append(f"upload {', '.join(missing_links)} first (the description links to it), or remove the link")
    if "{{chapters}}" in package.get("description", "").replace(" ", "") and not chapters_text:
        found.append("the description uses {{chapters}} but this video has no chapters file")
    if found:
        raise SystemExit("can't build the upload:\n- " + "\n- ".join(found))

    def expand(match):
        return chapters_text if match.group(1) == "chapters" else links[match.group(2)]

    description = PLACEHOLDER.sub(expand, package["description"]).strip()
    if len(description.encode("utf-8")) > DESCRIPTION_MAX_BYTES:
        raise SystemExit(f"the final description is {len(description.encode('utf-8'))} bytes; YouTube allows {DESCRIPTION_MAX_BYTES}")
    snippet = {"title": package["title"], "description": description, "tags": package["tags"],
               "categoryId": str(package["category"]), "defaultLanguage": package["language"]}
    if package.get("audio_language"):
        snippet["defaultAudioLanguage"] = package["audio_language"]
    status = {"privacyStatus": "private", "selfDeclaredMadeForKids": package["made_for_kids"],
              "containsSyntheticMedia": package["synthetic_media"], "embeddable": True}
    thumbnail = str((Path(project_dir) / package["thumbnail"]).resolve()) if package.get("thumbnail") else None
    return {"snippet": snippet, "status": status, "thumbnail": thumbnail, "for_render": package["for_render"]}
