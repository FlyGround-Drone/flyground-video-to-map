"""Generate a weight-free ONNX layout for local assembly from the original DA3 file."""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
import gzip
import json
import numpy as np
import onnx
from safetensors.numpy import load_file

ROOT = Path(".cache/da3-weights")
MANIFEST = json.loads(Path("src/modules/studio/reconstruction/models.json").read_text())


def recipe(name):
    checkpoint = ROOT / f"{name}.safetensors"
    with checkpoint.open("rb") as file:
        header = json.loads(file.read(int.from_bytes(file.read(8), "little")))
        start = file.tell()
    tensors = {}
    for key, array in load_file(checkpoint).items():
        assert header[key]["dtype"] == "F32"
        offset = start + header[key]["data_offsets"][0]
        # Three initializers are constant-folded views of camera and position tokens.
        parts = [(array, offset, 0)]
        if array.ndim == 2:
            parts.append((array.T, offset, array.shape[1]))
        if key.endswith(".camera_token"):
            parts.extend((a, offset + i*a.nbytes, 0) for i, a in enumerate(array[0]))
        if key.endswith(".pos_embed"):
            parts.append((array[0, 1:].T, offset + array.shape[-1]*4, array.shape[-1]))
        for source, pos, stride in parts:
            for a in (source, source.astype(np.float16)):
                tensors[sha256(a.tobytes()).digest()] = (pos, source.size, stride, a.itemsize)

    data = (ROOT / f"{name}.onnx").read_bytes()
    assert sha256(data).hexdigest() == MANIFEST[name]["sha256"]
    layout, graph = [], bytearray()
    last = 0
    for tensor in onnx.load_from_string(data).graph.initializer:
        raw = tensor.raw_data
        assert raw
        serialized = tensor.SerializeToString()
        index = data.index(serialized, last) + serialized.index(raw)
        graph.extend(data[last:index])
        source = tensors.get(sha256(raw).digest())
        if not source:
            raise ValueError(f"No upstream source for {tensor.name}")
        layout.append([*source, index])
        last = index + len(raw)
    graph.extend(data[last:])
    layout.sort()
    result = json.dumps(dict(layout=layout, graph=b64encode(graph).decode()), separators=(",", ":"))
    target = Path(f"scripts/reconstruction/{name}.json.gz")
    target.write_bytes(gzip.compress(result.encode(), mtime=0))
    print(name, len(layout), len(graph), target.stat().st_size)


for variant in ["small", "base"]:
    recipe(variant)
