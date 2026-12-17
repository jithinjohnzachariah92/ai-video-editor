"""Whether automatic captions can be trusted, checked before they go on the video.

Two failures seen on real footage, both silent in the render: Whisper translating instead of transcribing
(Malayalam speech came back as English words, so "captions in Malayalam" would show an English translation),
and long speech coming back with only a few words. Checks run on cached transcripts only; they never start a
transcription.
"""
import re

# Unicode ranges of languages written in their own script (ISO 639-1 code -> regex of that script's letters)
SCRIPTS = {
    "ml": r"[ഀ-ൿ]", "hi": r"[ऀ-ॿ]", "mr": r"[ऀ-ॿ]", "ta": r"[஀-௿]",
    "te": r"[ఀ-౿]", "kn": r"[ಀ-೿]", "bn": r"[ঀ-৿]", "gu": r"[઀-૿]",
    "pa": r"[਀-੿]", "ar": r"[؀-ۿ]", "ur": r"[؀-ۿ]", "ru": r"[Ѐ-ӿ]",
    "uk": r"[Ѐ-ӿ]", "el": r"[Ͱ-Ͽ]", "he": r"[֐-׿]", "th": r"[฀-๿]",
    "ja": r"[぀-ヿ一-鿿]", "zh": r"[一-鿿]", "ko": r"[가-힯]",
}
MIN_SCRIPT_SHARE = 0.5         # at least half the letters in the expected script
MIN_WORDS_PER_SPEECH_SECOND = 0.8   # people say ~2-3 words a second; far fewer means words went missing
MIN_SPEECH_SECONDS = 5


def script_share(words, language):
    """Share of letters written in the language's own script, or None for languages written in Latin letters."""
    pattern = SCRIPTS.get(language)
    if not pattern:
        return None
    letters = [c for w in words for c in w.get("w", "") if c.isalpha()]
    if not letters:
        return None
    return sum(1 for c in letters if re.match(pattern, c)) / len(letters)


def caption_findings(clip, words, speech, language):
    """Problems with a clip's transcript as captions, as render-check findings."""
    findings = []
    share = script_share(words, language)
    if share is not None and share < MIN_SCRIPT_SHARE:
        findings.append({"level": "fix", "code": "caption_translated", "where": clip,
                         "problem": f"the transcript isn't in {language} script ({share:.0%} of letters): Whisper translated "
                                    f"instead of transcribing, so these captions would show a translation",
                         "suggestion": "re-transcribe with a larger model (ggml-large-v3-turbo), set captions_lang to the "
                                       "language you want shown, or turn captions off for this footage", "command": None})
    speaking = sum(max(0.0, b - a) for a, b in speech or [])
    if speaking >= MIN_SPEECH_SECONDS and len(words) / speaking < MIN_WORDS_PER_SPEECH_SECOND:
        findings.append({"level": "warn", "code": "caption_missing_words", "where": clip,
                         "problem": f"only {len(words)} words for {speaking:.0f}s of speech: the transcript is missing words",
                         "suggestion": "check the captions by eye, or re-transcribe with a larger model", "command": None})
    return findings


def storyboard_caption_findings(storyboard, words_by_clip, speech_by_clip):
    """Caption problems for every captioned shot's clip (captions: auto), each clip once."""
    if storyboard.get("captions") != "auto":
        return []
    language = storyboard.get("captions_lang", "en")
    findings, seen = [], set()
    for number, shot in enumerate(storyboard.get("shots", []), start=1):
        clip = shot.get("clip")
        if not clip or shot.get("captions") is False or clip in seen:
            continue
        seen.add(clip)
        words = words_by_clip.get(clip)
        if words is None:
            findings.append({"level": "warn", "code": "caption_not_transcribed", "where": f"shot {number} ({clip})",
                             "problem": "not transcribed yet, so its captions can't be checked before the render",
                             "suggestion": f"bin/ave transcribe {clip} --lang {language}", "command": None})
            continue
        findings += [{**f, "where": f"shot {number} ({clip})"} for f in caption_findings(clip, words, speech_by_clip.get(clip), language)]
    return findings
