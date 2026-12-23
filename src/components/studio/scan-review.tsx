import { useCallback, useEffect, useRef, useState } from "react";
import { startTest } from "@/platform/flight";
import { ArrowLeft, ArrowRight, Check, Hand, Play, Undo2 } from "lucide-react";
import { transformPoint } from "@flyground/editor/modules/maps/geometry";
import { validateMap } from "@flyground/editor/modules/maps/schema";
import { remember, type Draft } from "@/modules/studio/drafts";
import { distance, eraseArea, reviewedDraft } from "../../modules/studio/reconstruction/review";
import type { Vec3 } from "@flyground/editor/modules/maps/contracts";
import type { TestSession } from "@flyground/editor/components/studio/flight";
import { Field } from "@flyground/editor/components/studio/fields";
import { useWords, type Word } from "@flyground/editor/components/studio/words";
import ScanView, { type PickTool } from "./scan-view";


export default function Review({
  initial,
  user,
  open,
  exit,
  limited,
}: {
  initial: Draft;
  user: string;
  open: (d: Draft) => void | Promise<void>;
  exit: () => void;
  limited: boolean;
}) {
  const w = useWords(),
    [tool, choose] = useState<PickTool>("orbit"),
    [marks, pick] = useState<Vec3[]>([]),
    [metres, measure] = useState(1),
    [radius, size] = useState(0.4),
    [start, place] = useState<Vec3 | undefined>(initial.review?.start),
    [transform, align] = useState(initial.manifest.transform!),
    [past, history] = useState(() => (initial.review?.surface ? [initial.review.surface] : [])),
    [accepted, approve] = useState(!!initial.review?.accepted),
    [error, fail] = useState<Word>(),
    [running, busy] = useState(false),
    [flight, fly] = useState<TestSession>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mesh = past.at(-1),
    length = marks.length === 2 ? distance(marks[0], marks[1]) : 0;
  const ratio = metres / length;
  const draft = reviewedDraft(initial, transform, start, accepted ? mesh : undefined);
  const hit = useCallback(
    (p: Vec3) => {
      if (tool === "measure") pick((rows) => (rows.length === 2 ? [p] : [...rows, p]));
      if (tool === "spawn") place(p);
      if (tool === "floor")
        align((t) => ({ ...t, offset: { ...t.offset, z: t.offset.z - transformPoint(p, t).z } }));
      if (tool === "erase" && mesh) {
        const result = eraseArea(mesh, p, radius / transform.scale);
        if (result.indices.length !== mesh.indices.length) {
          history((h) => [...h.slice(-15), result]);
          approve(false);
        }
      }
    },
    [tool, radius, mesh, transform.scale],
  );
  const saveReview = useCallback(
    () =>
      remember(user, {
        ...initial,
        manifest: { ...initial.manifest, transform },
        review: { start, surface: mesh, accepted },
      }),
    [user, initial, transform, start, mesh, accepted],
  );
  useEffect(() => {
    timer.current = setTimeout(() => void saveReview().catch(() => fail("storage")), 750);
    return () => clearTimeout(timer.current);
  }, [saveReview]);
  useEffect(() => () => flight?.dispose(), [flight]);
  async function goBack() {
    clearTimeout(timer.current);
    busy(true);
    try {
      await saveReview();
      exit();
    } catch {
      if (confirm(w("discardReview"))) exit();
      else busy(false);
    }
  }
  async function proceed(test: boolean) {
    busy(true);
    fail(undefined);
    try {
      validateMap(draft.manifest);
      if (test) {
        if (startTest) fly(await startTest(draft, limited));
      } else {
        clearTimeout(timer.current);
        try {
          await remember(user, draft);
        } catch {
          if (!confirm(w("discardReview"))) return;
        }
        await open(draft);
      }
    } catch {
      fail("limit");
    } finally {
      busy(false);
    }
  }
  if (flight)
    return (
      <>
        {flight.view}
        <button className="st-return" onClick={() => fly(undefined)}>
          <ArrowLeft />
          {w("back")}
        </button>
      </>
    );
  return (
    <main id="main" className="st st-review">
      <div className="st-wrap">
        <button autoFocus onClick={goBack} disabled={running}>
          <ArrowLeft />
          {w("back")}
        </button>
        <small>4 / 4 · {w("prepare")}</small>
      </div>
      <div className="st-review-grid">
        <div className="st-review-view">
          <ScanView
            draft={draft}
            surface={tool === "erase" || accepted ? mesh : undefined}
            marks={marks}
            tool={tool}
            hit={hit}
          />
        </div>
        <div className="st-review-panel">
          <h2>{w("prepare")}</h2>
          <div className="st-wrap">
            {(["orbit", "measure", "floor", "erase", "spawn"] as const).map((key) => (
              <button
                key={key}
                aria-pressed={tool === key}
                disabled={key === "erase" && !mesh}
                onClick={() => choose(key)}
              >
                {key === "orbit" && <Hand />}
                {w(key === "erase" ? "collisions" : key === "measure" ? "measureScan" : key)}
              </button>
            ))}
          </div>
          {tool === "orbit" && <p>{w("orbitHelp")}</p>}
          {tool === "spawn" && <p>{w("spawnHelp")}</p>}
          {tool === "measure" && (
            <>
              <p>
                {w("measureHelp")} ({marks.length}/2)
              </p>
              <div className="st-row">
                <Field label={w("lengthMetres")} value={metres} on={measure} min={0.01} max={1000} />
                <button
                  disabled={!(ratio >= 0.001 && ratio <= 100)}
                  onClick={() => {
                    align((t) => ({ ...t, scale: ratio }));
                    pick([]);
                    choose("floor");
                    approve(false);
                  }}
                >
                  <Check />
                  {w("applyScale")}
                </button>
              </div>
            </>
          )}
          {tool === "floor" && (
            <>
              <p>{w("floorHelp")}</p>
              <div className="st-row">
                <Field
                  label={w("height")}
                  min={-1000}
                  max={1000}
                  value={transform.offset.z}
                  on={(z) => align({ ...transform, offset: { ...transform.offset, z } })}
                />
                <Field
                  label={w("tilt")}
                  value={transform.rotation.x + 90}
                  min={-180}
                  max={180}
                  on={(x) => align({ ...transform, rotation: { ...transform.rotation, x: x - 90 } })}
                />
                <Field
                  label={w("rollScan")}
                  value={transform.rotation.z}
                  min={-180}
                  max={180}
                  on={(z) => align({ ...transform, rotation: { ...transform.rotation, z } })}
                />
              </div>
            </>
          )}
          {tool === "erase" && mesh && (
            <>
              <p>{w("eraseHelp")}</p>
              <div className="st-row">
                <Field label={w("radius")} value={radius} min={0.05} max={20} on={size} />
                <button
                  disabled={past.length < 2}
                  onClick={() => {
                    history((h) => h.slice(0, -1));
                    approve(false);
                  }}
                >
                  <Undo2 />
                  {w("undo")}
                </button>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={accepted}
                  disabled={!mesh.indices.length}
                  onChange={(e) => approve(e.target.checked)}
                />
                {w("approveSurface")}
              </label>
            </>
          )}
          <small>{w(accepted ? "collisionOn" : mesh ? "collisionOff" : "noSurface")}</small>
          {error && <p role="alert">{w(error)}</p>}
          <div className="st-wrap">
            {startTest && <button onClick={() => proceed(true)} disabled={running}>
              <Play />
              {w("test")}
            </button>}
            <button className="primary" onClick={() => proceed(false)} disabled={running}>
              {w(startTest ? "build" : "export")}
              <ArrowRight />
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
