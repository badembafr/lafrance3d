"""
python3 tools/sounds/voices.py <folder of the models>
Says every sentence of the street with French voices whose license allows it, and writes public/sounds/voices/.

Models of https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models, unpacked in the folder:
  vits-piper-fr_FR-siwis-medium   one woman, recordings of the SIWIS corpus, CC BY 4.0
  vits-piper-fr_FR-upmc-medium    a woman and a man, recordings of UPMC for MaryTTS, CC BY-SA 4.0
  sherpa-onnx-whisper-small       (asr-models) listens to each take, so that nobody says something else
pip install piper-tts sherpa-onnx pyworld numpy, and ffmpeg.

A synthetic voice reads: it does not shout. Several takes are made, the liveliest one that is still understood is kept,
then its melody is widened and its tone raised, more or less according to the mood of the sentence.
Each file is a plain MP3 that anyone can listen to: all the sentences, one after the other. voices.json says where each one starts.
"""
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
import pyworld
import sherpa_onnx
from piper import PiperVoice, SynthesisConfig

RATE = 22050
OUT = Path("public/sounds/voices")
VOICES = {
    "woman-1": ("siwis", None),
    "woman-2": ("upmc", 0),
    "man-1": ("upmc", 1),
}
"""Other people, made from the same recordings: whose, tone, size of the throat, pace. A larger throat is an older or heavier person."""
CHARACTERS = {
    "man-2": ("man-1", 0.82, 0.9, 0.9),
    "man-3": ("man-1", 1.2, 1.09, 1.1),
    "woman-3": ("woman-2", 0.84, 0.92, 0.92),
    "woman-4": ("woman-1", 1.14, 1.08, 1.08),
}
# speed, how free the voice is, tone, width of the melody, brightness in decibels, takes
MOODS = {
    "calm": (1.0, 0.7, 1.0, 1.15, 0, 3),
    "cross": (0.94, 0.85, 1.05, 1.45, 2, 5),
    "shouted": (0.86, 0.95, 1.2, 1.6, 5, 6),
    "hurt": (1.1, 0.9, 0.96, 1.4, -1, 5),
}
"""Below this likeness, from 0 to 1, a take is not understood."""
UNDERSTOOD = 0.72


def plain(text):
    text = unicodedata.normalize("NFD", text.lower())
    return re.sub(r"[^a-z0-9]+", "", "".join(c for c in text if not unicodedata.combining(c)))


def ear(folder):
    m = next(folder.glob("*whisper-small"))
    return sherpa_onnx.OfflineRecognizer.from_whisper(
        encoder=str(m / "small-encoder.int8.onnx"),
        decoder=str(m / "small-decoder.int8.onnx"),
        tokens=str(m / "small-tokens.txt"),
        language="fr",
        num_threads=2,
    )


def heard(recognizer, sound):
    stream = recognizer.create_stream()
    # People speak fast in the street.
    stream.set_option("max_tokens_per_second", "25")
    stream.accept_waveform(RATE, sound.astype(np.float32))
    recognizer.decode_stream(stream)
    return stream.result.text


def melody(sound):
    x = sound.astype(np.float64)
    f0, t = pyworld.harvest(x, RATE, f0_floor=70, f0_ceil=520)
    return x, f0, t


def liveliness(sound):
    _, f0, _ = melody(sound)
    voiced = f0[f0 > 0]
    return 0 if len(voiced) < 8 else np.percentile(np.log(voiced), 92) - np.percentile(np.log(voiced), 8)


def act(sound, tone, width):
    """The same words with another tone and a wider melody; the timbre stays that of the person."""
    x, f0, t = melody(sound)
    voiced = f0 > 0
    if tone == 1 and width == 1 or voiced.sum() < 8:
        return sound
    envelope = pyworld.cheaptrick(x, f0, t, RATE)
    breath = pyworld.d4c(x, f0, t, RATE)
    middle = np.exp(np.median(np.log(f0[voiced])))
    f0[voiced] = np.clip(middle * tone * (f0[voiced] / middle) ** width, 65, 560)
    return pyworld.synthesize(f0, envelope, breath, RATE).astype(np.float32)


def another(sound, tone, throat, pace):
    """The same sentence said by somebody else: the tone, the resonances of the throat and the pace change, each on its own."""
    x, f0, t = melody(sound)
    envelope = pyworld.cheaptrick(x, f0, t, RATE)
    breath = pyworld.d4c(x, f0, t, RATE)
    bins = np.arange(envelope.shape[1])
    warp = lambda rows: np.array([np.interp(bins / throat, bins, row) for row in rows])
    said = pyworld.synthesize(np.where(f0 > 0, np.clip(f0 * tone, 60, 560), 0), warp(envelope).copy(order="C"), warp(breath).copy(order="C"), RATE, 5.0 / pace)
    return said.astype(np.float32)


def heard_from(piece):
    """The samples of one sentence of an MP3."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-"], input=piece, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)


def characters(index, sentences):
    for name, (whose, tone, throat, pace) in CHARACTERS.items():
        for part, list_ in sentences.items():
            sound = (OUT / f"{whose}-{part}.mp3").read_bytes()
            whole = b""
            places = {}
            before, there = said_before(f"{name}-{part}")
            for sentence in list_:
                text = sentence["text"]
                start, length = there.get(text) or index[f"{whose}-{part}"][text]
                piece = (before if text in there else sound)[start : start + length]
                if text not in there:
                    with tempfile.NamedTemporaryFile(suffix=".mp3") as file:
                        finish(another(heard_from(piece), tone, throat, pace), 0, file.name)
                        piece = Path(file.name).read_bytes()
                places[text] = [len(whole), len(piece)]
                whole += piece
            (OUT / f"{name}-{part}.mp3").write_bytes(whole)
            index[f"{name}-{part}"] = places
            print(name, part, len(whole) // 1000, "KB", flush=True)


def finish(sound, bright, file):
    """Silences cut, clearer when shouted, all as loud as each other, then MP3 frames that can be cut anywhere."""
    quiet = "silenceremove=start_periods=1:start_threshold=-46dB"
    chain = [quiet, "areverse", quiet, "areverse", "highpass=f=90"]
    if bright > 0:
        chain += [f"equalizer=f=2600:t=q:w=0.9:g={bright}", "acompressor=threshold=-20dB:ratio=4:attack=4:release=90:makeup=2"]
    chain += ["loudnorm=I=-17:TP=-1.5:LRA=7", f"aresample={RATE}", "afade=t=in:d=0.008"]
    command = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-af", ",".join(chain)]
    command += ["-ac", "1", "-ar", str(RATE), "-c:a", "libmp3lame", "-b:a", "32k", "-reservoir", "0", "-write_xing", "0", "-id3v2_version", "0", "-map_metadata", "-1", file]
    subprocess.run(command, input=sound.astype(np.float32).tobytes(), check=True)


def said_before(name):
    """What is already recorded is kept: only new sentences are said. Delete the folder to say everything again."""
    sound, index = OUT / f"{name}.mp3", OUT / "voices.json"
    if not (sound.exists() and index.exists()):
        return b"", {}
    return sound.read_bytes(), json.loads(index.read_text()).get(name, {})


def main(folder, only):
    sentences = json.loads(subprocess.check_output(["npx", "tsx", "tools/sounds/sentences.ts"]))
    listener = ear(folder)
    OUT.mkdir(parents=True, exist_ok=True)
    index = {}
    doubtful = []
    models = {}
    for name, (model, speaker) in VOICES.items():
        if only and name != only:
            continue
        if model not in models:
            models[model] = PiperVoice.load(str(next(folder.glob(f"*fr_FR-{model}-medium/*.onnx"))))
        for part, list_ in sentences.items():
            whole = b""
            places = {}
            before, there = said_before(f"{name}-{part}")
            for n, sentence in enumerate(list_):
                if sentence["text"] in there:
                    start, length = there[sentence["text"]]
                    places[sentence["text"]] = [len(whole), length]
                    whole += before[start : start + length]
                    continue
                speed, free, tone, width, bright, takes = MOODS[sentence["mood"]]
                config = SynthesisConfig(speaker_id=speaker, length_scale=speed, noise_scale=free, noise_w_scale=free)
                made = []
                for _ in range(takes):
                    sound = np.concatenate([c.audio_float_array for c in models[model].synthesize(sentence["text"], config)])
                    made.append((liveliness(sound), sound))
                best = (0, None)
                for _, sound in sorted(made, key=lambda m: -m[0]):
                    acted = act(sound, tone, width)
                    likeness = SequenceMatcher(None, plain(sentence["text"]), plain(heard(listener, acted))).ratio()
                    if likeness > best[0]:
                        best = (likeness, acted)
                    if likeness >= UNDERSTOOD:
                        break
                if best[0] < UNDERSTOOD:
                    doubtful.append(f"{name}: {sentence['text']} ({best[0]:.2f})")
                with tempfile.NamedTemporaryFile(suffix=".mp3") as file:
                    finish(best[1] if best[1] is not None else made[0][1], bright, file.name)
                    piece = Path(file.name).read_bytes()
                places[sentence["text"]] = [len(whole), len(piece)]
                whole += piece
                if n % 20 == 0:
                    print(name, part, n, len(whole) // 1000, "KB", flush=True)
            (OUT / f"{name}-{part}.mp3").write_bytes(whole)
            index[f"{name}-{part}"] = places
    if not only:
        characters(index, sentences)
    file = OUT / "voices.json"
    known = json.loads(file.read_text()) if file.exists() else {}
    file.write_text(json.dumps({**known, **index}, ensure_ascii=False, separators=(",", ":")) + "\n")
    print("less well understood, listen to them:", *doubtful, sep="\n  ")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else None)
