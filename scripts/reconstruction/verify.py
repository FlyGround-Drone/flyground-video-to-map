"""Compare ONNX exports to the pinned PyTorch model. No user media."""
import argparse
import json
from pathlib import Path
import numpy as np
import onnxruntime as ort
from onnxruntime.quantization import quantize_dynamic, QuantType

parser = argparse.ArgumentParser()
parser.add_argument("variant", choices=["small", "base"])
parser.add_argument("--int8", action="store_true")
args = parser.parse_args()
root = Path(".cache/da3-weights")
name = args.variant
reference = np.load(root / f"{name}-reference.npz")
options = ort.SessionOptions()
options.intra_op_num_threads = 4
options.log_severity_level = 3
results = {}
for suffix in (["-fp32", "", "-int8"] if args.int8 else ["-fp32", ""]):
    out = root / f"{name}{suffix}.onnx"
    if suffix == "-int8":
        quantize_dynamic(str(root / f"{name}-fp32.onnx"), str(out),
                         op_types_to_quantize=["MatMul", "Gemm"], weight_type=QuantType.QInt8)
    session = ort.InferenceSession(str(out), options, providers=["CPUExecutionProvider"])
    estimates = session.run(None, {"images": reference["images"]})
    errors = {}
    for value, key in zip(estimates, ["depth", "confidence", "camera"], strict=True):
        truth = reference[key]
        if value.shape != truth.shape or not np.isfinite(value).all():
            raise ValueError(f"Bad {key} tensor")
        errors[key] = float(np.linalg.norm(value - truth) / np.linalg.norm(truth))
    results[suffix or "-fp16-weights"] = dict(relative_l2=errors, bytes=out.stat().st_size)
    print(out, errors, flush=True)
    del session
    if suffix != "-int8" and (not np.isfinite(list(errors.values())).all() or max(errors.values()) > .03):
        raise ValueError("Exceeded the export tolerance")
(root / f"{name}-validation.json").write_text(json.dumps(results, indent=2) + "\n")
