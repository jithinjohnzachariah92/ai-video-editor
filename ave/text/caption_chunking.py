"""Turn word timings into reel-style captions: short chunks, current word highlighted, small pop-in.

A new chunk starts after `words_per_chunk` words, a pause over 0.6 s, or punctuation.
Modes: "highlight" (one event per word, active word coloured) or "chunk" (plain lines).
"""
from ave.text.ass_subtitle_format import ass_color, escape_text
from ave.workspace_paths import OUTPUT_SIZES

PAUSE_BREAK_SECONDS = 0.6
BRIDGE_GAP_SECONDS = 0.35          # keep a chunk on screen until the next one if the gap is short
BREAK_AFTER = ".?!,"


def group_words(words, words_per_chunk):
    """words: [{"w", "s", "e"}] -> list of chunks (lists of words)."""
    chunks, current = [], []
    for word in words:
        if current and (len(current) >= words_per_chunk
                        or word["s"] - current[-1]["e"] > PAUSE_BREAK_SECONDS
                        or current[-1]["w"][-1:] in BREAK_AFTER):
            chunks.append(current)
            current = []
        current.append(word)
    if current:
        chunks.append(current)
    return chunks


def caption_events(words, style, output_format, offset=0.0):
    """ASS events for captions. `words` are on the shot's timeline; `offset` moves them to the video's."""
    width, height = OUTPUT_SIZES[output_format]
    c = style.get("caption", {})
    chunks = group_words(words, int(c.get("words_per_chunk", 3)))
    position = f"\\an5\\pos({width/2:.0f},{height * float(c.get('y', 70)) / 100:.0f})"
    highlight, base = ass_color(c.get("highlight", "#FFD54A")), ass_color(c.get("color", "#FFFFFF"))
    events = []
    for i, chunk in enumerate(chunks):
        end = chunk[-1]["e"]
        if i + 1 < len(chunks) and chunks[i + 1][0]["s"] - end < BRIDGE_GAP_SECONDS:
            end = chunks[i + 1][0]["s"]
        tokens = [w["w"].upper() if c.get("uppercase", True) else w["w"] for w in chunk]
        if c.get("mode", "highlight") == "highlight":
            for j, word in enumerate(chunk):
                word_end = chunk[j + 1]["s"] if j + 1 < len(chunk) else end
                text = " ".join(f"{{\\c{highlight}}}{escape_text(t)}{{\\c{base}}}" if k == j else escape_text(t)
                                for k, t in enumerate(tokens))
                pop = "\\fscx88\\fscy88\\t(0,90,\\fscx100\\fscy100)" if j == 0 else ""
                events.append((word["s"] + offset, word_end + offset, "caption", f"{{{position}{pop}}}{text}"))
        else:
            events.append((chunk[0]["s"] + offset, end + offset, "caption",
                           f"{{{position}\\fad(80,80)}}" + escape_text(" ".join(tokens))))
    return events
