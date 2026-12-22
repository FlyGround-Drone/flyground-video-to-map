"""Generate fixed, four-view DA3 graphs from the pinned upstream sources."""
import argparse
import hashlib
import json
from pathlib import Path
from unittest.mock import patch

import numpy as np
import onnx
from onnx import helper, numpy_helper
import torch
from safetensors.torch import load_file

from depth_anything_3.cfg import create_object, load_config
from depth_anything_3.model.dinov2 import vision_transformer

WEIGHTS = {
    "small": (392, "364492e38a3a06d221ac75da7f6621ada3f2361cd24fde11ba79091e9f40efcf"),
    "base": (504, "e01067dc1659613083d9145a9a2547ccdbe6ccbbf83c4fe7b3e8a4e2bdae78b5"),
}
ROOT = Path(".cache/da3-weights")


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


class FourViews(torch.nn.Module):
    def __init__(self, variant, size):
        super().__init__()
        self.size = size
        self.net = create_object(load_config(f"depth_anything_3.configs.da3-{variant}"))
        path = ROOT / f"{variant}.safetensors"
        if digest(path) != WEIGHTS[variant][1]:
            raise ValueError(f"Unexpected checkpoint: {path}")
        state = {k.removeprefix("model."): v for k, v in load_file(path).items()}
        # Safetensors saves the shared auxiliary layer norm only once.
        for i in range(1, 4):
            for field in ("weight", "bias"):
                name = f"head.scratch.output_conv2_aux.0.2.{field}"
                state.setdefault(name.replace("aux.0.", f"aux.{i}."), state[name])
        self.net.load_state_dict(state)

    def forward(self, images):
        features, _ = self.net.backbone(images, export_feat_layers=[])
        prediction = self.net.head(features, self.size, self.size, patch_start_idx=0)
        # Camera-to-world translation, quaternion XYZW, vertical and horizontal FOV.
        # Decode in JS to avoid exporting ScatterND and scripted matrix inverses.
        camera = self.net.cam_dec(features[-1][1])
        return prediction["depth"], prediction["depth_conf"], camera


def attention(q, k, v, **kwargs):
    if kwargs.get("attn_mask") is not None or kwargs.get("dropout_p"):
        raise ValueError("Expected unmasked evaluation attention")
    # Keep a single attention matrix below the WebGPU storage binding limit.
    keys = k.transpose(-2, -1) * (int(k.shape[-1]) ** -0.5)
    # Slices and a tree of concatenations avoid binding all 21 chunks at once.
    chunks = [(q[..., i:i+256, :] @ keys).softmax(-1) @ v
              for i in range(0, int(q.shape[-2]), 256)]
    while len(chunks) > 1:
        chunks = [torch.cat(chunks[i:i+4], dim=-2) for i in range(0, len(chunks), 4)]
    return chunks[0]


def compress(path, out):
    # Store large parameters at half precision. Keep reductions and pose arithmetic FP32.
    model = onnx.load(path)
    # The legacy exporter promotes the UV linspace to double in Einsum.
    # Explicitly restore the float32 positional embedding used in PyTorch.
    for node in model.graph.node:
        if node.op_type == "Constant" and node.name.startswith("/head/"):
            value = node.attribute[0].t
            if value.data_type == onnx.TensorProto.DOUBLE:
                value.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(value).astype(np.float32)))
    onnx.save(model, path)
    casts = []
    for weight in model.graph.initializer:
        if weight.data_type == onnx.TensorProto.FLOAT and len(weight.raw_data) >= 1024:
            name = weight.name
            a = numpy_helper.to_array(weight).astype(np.float16)
            if not np.isfinite(a).all():
                raise ValueError(name)
            weight.CopyFrom(numpy_helper.from_array(a, name + ".fp16"))
            casts.append(helper.make_node("Cast", [weight.name], [name], to=onnx.TensorProto.FLOAT))
    for node in reversed(casts):
        model.graph.node.insert(0, node)
    onnx.checker.check_model(model)
    onnx.save(model, out)


@torch.no_grad()
def export(variant):
    size, _ = WEIGHTS[variant]
    model = FourViews(variant, size).eval()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    torch.manual_seed(29)
    torch.set_num_threads(4)
    images = torch.randn(1, 4, 3, size, size, device=device)
    model = model.to(device)
    print(variant, device, flush=True)
    # Anchor each window on its first view. All other views keep temporal order.
    with patch.object(vision_transformer, "THRESH_FOR_REF_SELECTION", 5):
        original = model(images)
        np.savez(ROOT / f"{variant}-reference.npz", images=images.cpu().numpy(),
                 **{k: t.cpu().numpy() for k, t in zip(["depth", "confidence", "camera"], original)})
        target = ROOT / f"{variant}-fp32.onnx"
        with patch("torch.nn.functional.scaled_dot_product_attention", attention), patch(
            "torch.cartesian_prod", lambda *v: torch.stack(torch.meshgrid(*v, indexing="ij"), -1).reshape(-1, 2)
        ):
            torch.onnx.export(model, images, str(target), input_names=["images"],
                              output_names=["depth", "confidence", "camera"],
                              opset_version=17, dynamo=False)
    dest = ROOT / f"{variant}.onnx"
    compress(target, dest)
    print(json.dumps({"name": variant, "size": size, "bytes": dest.stat().st_size, "sha256": digest(dest)}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("variant", choices=WEIGHTS)
    export(parser.parse_args().variant)
