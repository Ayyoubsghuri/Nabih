"""Says texts with Pocket TTS, each in its WAV. The request comes as JSON on the input: language, voice, items [{text, out}],
and live: a folder for the sound in pieces, to be heard while the rest is made."""
import json, sys
import numpy as np
from pocket_tts import TTSModel
from scipy.io import wavfile

a = json.loads(sys.stdin.buffer.read().decode("utf-8"))
print("STEP loading the voice", flush=True)
model = TTSModel.load_model(language=a["language"])
state = model.get_state_for_audio_prompt(a["voice"])
seconds = 0
count = 0


def give(sound):
    """A piece of what is said, in the folder of the player."""
    global count
    count += 1
    wavfile.write(f"{a['live']}/{count}.wav", model.sample_rate, (np.clip(sound, -1, 1) * 32767).astype("<i2"))
    print(f"PIECE {count}", flush=True)


def quiet(sound, size=1200):
    """Where the last two seconds are the most silent: a cut there is not heard."""
    start = max(0, sound.size - 2 * model.sample_rate)
    tail = np.abs(sound[start:])
    tail = tail[: tail.size // size * size].reshape(-1, size).mean(axis=1)
    return start + int(tail.argmin()) * size + size // 2


for item in a["items"]:
    parts = []
    wait = np.zeros(0, dtype=np.float32)
    for piece in model.generate_audio_stream(state, item["text"]):
        parts.append(piece.numpy().reshape(-1))
        seconds += parts[-1].size / model.sample_rate
        print(f"SAID {seconds:.1f}", flush=True)
        if a.get("live"):
            wait = np.concatenate([wait, parts[-1]])
            if wait.size > 6 * model.sample_rate:
                cut = quiet(wait)
                give(wait[:cut])
                wait = wait[cut:]
    if a.get("live") and wait.size:
        give(wait)
    sound = np.clip(np.concatenate(parts), -1, 1)
    wavfile.write(item["out"], model.sample_rate, (sound * 32767).astype("<i2"))
print("DONE", flush=True)
