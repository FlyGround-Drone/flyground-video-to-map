import { Canvas, useThree } from "@react-three/fiber";
import { useState, useEffect, useMemo, useCallback } from "react";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { alignmentQuaternion, transformPoint } from "@flyground/editor/modules/maps/geometry";
import { enuToView } from "@flyground/editor/modules/sim/math";
import type { Vec3, CollisionMesh } from "@flyground/editor/modules/maps/contracts";
import type { Draft } from "@/modules/studio/drafts";
import Spark from "@flyground/editor/modules/render/spark-scene";
import { useWords } from "@flyground/editor/components/studio/words";

export type PickTool = "orbit" | "measure" | "floor" | "erase" | "spawn";
type Props = {
  draft: Draft;
  surface?: CollisionMesh;
  tool?: PickTool;
  marks?: Vec3[];
  hit?: (point: Vec3) => void;
};
function Scene({ draft, surface, tool, marks, hit, url, fail }: Props & { url: string; fail: () => void }) {
  const { camera, gl, invalidate } = useThree();
  const [points, setPoints] = useState<Float32Array>();
  const selectable = Boolean(hit);
  const t = draft.manifest.transform!;
  const orient = alignmentQuaternion(t);
  const rotation = new T.Quaternion()
    .setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2)
    .multiply(new T.Quaternion(orient.x, orient.y, orient.z, orient.w));
  const geometry = useMemo(() => {
    if (!surface) return;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(surface.vertices, 3));
    g.setIndex(surface.indices);
    return g;
  }, [surface]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => {
    if (!selectable || !draft.scan) return;
    let current = true;
    void draft.scan
      .arrayBuffer()
      .then((buffer) => {
        if (!current) return;
        const src = new Float32Array(buffer),
          rgba = new Uint8Array(buffer);
        const stride = Math.ceil(buffer.byteLength / (32 * 100000)),
          list = [];
        for (let i = 0; i < src.length; i += 8 * stride) {
          if (rgba[i * 4 + 27] >= 48) list.push(src[i], src[i + 1], src[i + 2]);
        }
        setPoints(Float32Array.from(list));
      })
      .catch(fail);
    return () => {
      current = false;
    };
  }, [draft.scan, fail, selectable]);
  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controls.target.set(0, 1.6, -2);
    controls.enableDamping = false;
    controls.minDistance = 0.05;
    controls.update();
    controls.addEventListener("change", invalidateOrbits);
    function invalidateOrbits() {
      invalidate();
    }
    return () => controls.dispose();
  }, [camera, gl, invalidate]);

  const status = useCallback(
    ({ error }: { error?: string }) => {
      if (error) fail();
    },
    [fail],
  );
  return (
    <>
      <color attach="background" args={["#23362d"]} />
      <Spark
        asset={{ previewUrl: url, local: true }}
        map={draft.manifest}
        level={tool && !matchMedia("(pointer:coarse)").matches ? 2 : 1}
        onStatus={status}
      />
      {tool === "floor" && <gridHelper args={[40, 40, 0xff983d, 0x829e8c]} />}
      <group quaternion={rotation} position={enuToView(t.offset)} scale={t.scale}>
        {surface && geometry && (
          <mesh
            geometry={geometry}
            renderOrder={10}
            onClick={(e) => {
              if (tool === "erase" && e.delta < 6) {
                e.stopPropagation();
                hit?.(e.object.worldToLocal(e.point.clone()));
              }
            }}
          >
            <meshBasicMaterial
              color="#ff9a3e"
              transparent
              opacity={0.42}
              depthTest={false}
              depthWrite={false}
              side={T.DoubleSide}
            />
          </mesh>
        )}
        {points && tool !== "erase" && tool !== "orbit" && (
          <points
            onClick={(e) => {
              if (e.delta >= 6 || e.index === undefined) return;
              e.stopPropagation();
              const j = e.index * 3;
              hit?.({ x: points[j], y: points[j + 1], z: points[j + 2] });
            }}
          >
            <bufferGeometry>
              <bufferAttribute attach="attributes-position" args={[points, 3]} />
            </bufferGeometry>
            <pointsMaterial colorWrite={false} depthWrite={false} size={0.01} />
          </points>
        )}
      </group>
      {marks?.map((mark, i) => (
        <mesh key={i} position={enuToView(transformPoint(mark, t))} renderOrder={11}>
          <sphereGeometry args={[0.031, 12, 8]} />
          <meshBasicMaterial color="#ff8b16" depthTest={false} transparent />
        </mesh>
      ))}
      {tool === "spawn" && (
        <mesh position={enuToView(draft.manifest.spawn)} renderOrder={11}>
          <octahedronGeometry args={[0.044]} />
          <meshBasicMaterial color="#7bffb5" depthTest={false} transparent />
        </mesh>
      )}
    </>
  );
}
export default function ScanView(props: Props) {
  const [url, set] = useState(""),
    [error, show] = useState(false),
    w = useWords();
  const fail = useCallback(() => show(true), []);
  const blob = props.draft.scan;
  useEffect(() => {
    if (!blob) return;
    const next = URL.createObjectURL(blob);
    queueMicrotask(() => set(next));
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return error ? (
    <p role="alert">{w("failed")}</p>
  ) : (
    <Canvas
      fallback={<p role="alert">{w("failed")}</p>}
      dpr={[1, 1.5]}
      frameloop="demand"
      raycaster={{
        params: {
          Points: { threshold: 0.041 * props.draft.manifest.transform!.scale },
          Mesh: {},
          Line: { threshold: 1 },
          LOD: {},
          Sprite: {},
        },
      }}
      camera={{ position: [0, 1.6, 0], near: 0.01, far: 3000, fov: 54 }}
    >
      {url && <Scene {...props} url={url} fail={fail} />}
    </Canvas>
  );
}
