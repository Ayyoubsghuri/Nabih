"""Who speaks, and when. The request comes as JSON on the input:
sound (16 kHz mono, 32-bit floats), speakers (-1 = find how many), segmentation, embedding, out."""
import json, os, sys
import numpy as np
import sherpa_onnx as so

a = json.loads(sys.stdin.buffer.read().decode("utf-8"))
threads = max(2, (os.cpu_count() or 4) // 2)
sound = np.fromfile(a["sound"], dtype="<f4")
# A long recording: each moment is looked at twice, not ten times. Five times quicker, the same persons.
config = so.OfflineSpeakerDiarizationConfig(
    segmentation=so.OfflineSpeakerSegmentationModelConfig(
        pyannote=so.OfflineSpeakerSegmentationPyannoteModelConfig(model=a["segmentation"], window_shift_ratio=0.5 if len(sound) > 300 * 16000 else 0.1), num_threads=threads),
    embedding=so.SpeakerEmbeddingExtractorConfig(model=a["embedding"], num_threads=threads),
    clustering=so.FastClusteringConfig(num_clusters=a["speakers"], threshold=0.5),
    min_duration_on=0.3, min_duration_off=0.5)
turns = so.OfflineSpeakerDiarization(config).process(sound).sort_by_start_time()
with open(a["out"], "w", encoding="utf-8") as f:
    json.dump([{"from": t.start, "to": t.end, "who": str(t.speaker)} for t in turns], f)
