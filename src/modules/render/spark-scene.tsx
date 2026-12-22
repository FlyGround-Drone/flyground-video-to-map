"use client";
import { useEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { SparkRenderer, SplatMesh, SplatFileType } from "@sparkjsdev/spark";
import * as THREE from "three";
import { loadScanBytes, type ScanAsset } from "../maps/scan";
import { alignmentQuaternion, IDENTITY_TRANSFORM } from "../maps/geometry";
import type { MapManifest } from "../maps/contracts";
import { enuToView } from "../sim/math";
export interface ScanStatus {
  ready: boolean;
  text: string;
  error?: string;
}
interface Props {
  asset: ScanAsset;
  map: MapManifest;
  level: number;
  onStatus: (state: ScanStatus) => void;
}
function align(mesh: SplatMesh, map: MapManifest) {
  const t = map.transform ?? IDENTITY_TRANSFORM,
    q = alignmentQuaternion(t);
  mesh.quaternion
    .setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
    .multiply(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  mesh.position.set(...enuToView(t.offset));
  mesh.scale.setScalar(t.scale);
}
const splatBudget = [60_000, 120_000, 200_000];
export default function SparkScene({ asset, map, level, onStatus }: Props) {
  const { gl, scene, invalidate } = useThree(),
    state = useRef<{ spark: SparkRenderer; mesh?: SplatMesh; detailed: boolean; cancelled: boolean } | null>(null);
  const latestLevel = useRef(level);
  const latestMap = useRef(map);
  useEffect(() => {
    latestMap.current = map;
    if (state.current?.mesh) align(state.current.mesh, map);
  }, [map]);
  useEffect(() => {
    latestLevel.current = level;
    if (state.current) state.current.spark.lodSplatCount = splatBudget[level];
  }, [level]);
  useEffect(() => {
    const abort = new AbortController();
    const spark = new SparkRenderer({
      renderer: gl,
      onDirty: () => invalidate(),
      lodSplatCount: splatBudget[latestLevel.current],
      maxPagedSplats: 524288,
      numLodFetchers: 1,
      minSortIntervalMs: 20,
      maxStdDev: 2.5,
    });
    const current = { spark, mesh: undefined as SplatMesh | undefined, detailed: false, cancelled: false };
    state.current = current;
    scene.add(spark);
    async function load(url: string, detail: boolean) {
      onStatus({ ready: detail, text: detail ? "Loading additional scan detail…" : "Loading scan preview…" });
      const bytes = await loadScanBytes(url, abort.signal, (fraction) => {
        if (!current.cancelled)
          onStatus({ ready: detail, text: `${detail ? "Detail" : "Preview"} ${Math.round(fraction * 100)}%` });
      });
      if (current.cancelled) return;
      const sourceCount = bytes.byteLength / 32;
      const mesh = new SplatMesh({
        fileBytes: bytes,
        fileType: SplatFileType.SPLAT,
        lod: true,
        nonLod: false,
        editable: false,
        raycastable: false,
      });
      try {
        await mesh.initialized;
      } catch (error) {
        mesh.dispose();
        throw error;
      }
      if (current.cancelled) {
        mesh.dispose();
        return;
      }
      align(mesh, latestMap.current);
      mesh.maxSh = 0;
      // Keep the preview until the replacement has decoded, then release it immediately.
      if (current.mesh) {
        scene.remove(current.mesh);
        current.mesh.dispose();
      }
      current.mesh = mesh;
      scene.add(mesh);
      invalidate();
      onStatus({
        ready: true,
        text: `${detail ? "Detailed scan" : "Scan preview"} · ${sourceCount.toLocaleString("en")} source splats`,
      });
    }
    void load(asset.previewUrl, false).catch((error) => {
      if (!current.cancelled)
        onStatus({
          ready: false,
          text: "Scan unavailable",
          error: error instanceof Error ? error.message : String(error),
        });
    });
    // A stable quality increase is decided by the shared frame budget, not device branding.
    const timer = window.setInterval(() => {
      if (latestLevel.current >= 1 && asset.detailUrl && current.mesh && !current.detailed) {
        current.detailed = true;
        void load(asset.detailUrl, true).catch(() => {
          if (!current.cancelled) onStatus({ ready: true, text: "Preview active · extra detail unavailable" });
        });
      }
    }, 2000);
    return () => {
      current.cancelled = true;
      abort.abort();
      window.clearInterval(timer);
      if (current.mesh) {
        scene.remove(current.mesh);
        current.mesh.dispose();
      }
      scene.remove(spark);
      spark.dispose();
      state.current = null;
    };
  }, [asset.previewUrl, asset.detailUrl, gl, onStatus, scene, invalidate]);
  return null;
}
