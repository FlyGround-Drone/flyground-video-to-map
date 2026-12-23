import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, ArrowRight, Download, Film, MoveRight, ShieldCheck } from "lucide-react";
import { blank, remember, type Draft } from "@/modules/studio/drafts";
import { videoCapable, inspectClip, reconstruct } from "../../modules/studio/video";
import type { Sample } from "../../modules/studio/reconstruction/selection";
import type { Plan, Result, Quality, ScanMessage } from "../../modules/studio/reconstruction/profiles";
import { cacheName, cacheKey } from "../../modules/studio/reconstruction/profiles";
import models from "../../modules/studio/reconstruction/models.json";
import { useWords, type Word } from "@flyground/editor/components/studio/words";

const Preview = dynamic(() => import("./scan-view"), { ssr: false });
type Progress = Extract<ScanMessage, { kind: "progress" }>;

export default function Video({
  user,
  open,
  back,
  standalone = false,
}: {
  user: string;
  open: (d: Draft) => void;
  back?: () => void;
  standalone?: boolean;
}) {
  const w = useWords(),
    video = useRef<HTMLVideoElement>(null),
    task = useRef<AbortController | null>(null);
  const [choices, setChoices] = useState<Plan[]>(),
    [quality, pick] = useState<Quality>("balanced"),
    [file, choose] = useState<File>(),
    [duration, setDuration] = useState(0),
    [start, at] = useState(0),
    [seconds, length] = useState(0),
    [checked, check] = useState<Sample[]>(),
    [progress, tick] = useState<Progress>(),
    [error, fail] = useState<Word>(),
    [preview, keep] = useState<Draft>(),
    [saved, stored] = useState<boolean>(),
    [local, found] = useState<string>();
  const plan = choices?.find((p) => p.quality === quality) ?? choices?.[0];
  const max = choices?.at(-1)?.seconds ?? 0;
  const available = choices?.filter((p) => p.seconds >= seconds);
  const suggested =
    available?.find((p) => p.quality === "balanced" && p.variant === "base") ?? available?.[0];
  useEffect(() => {
    let active = true;
    void videoCapable().then((list) => {
      if (active) setChoices(list);
    });
    return () => {
      active = false;
      task.current?.abort();
    };
  }, []);
  useEffect(() => {
    const v = video.current;
    if (!file || !v) return;
    const url = URL.createObjectURL(file);
    v.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const variant = plan?.variant;
  const cached = variant && variant === local;
  useEffect(() => {
    let active = true;
    if (variant)
      void Promise.resolve()
        .then(() => caches.open(cacheName))
        .then((cache) => cache.match(cacheKey(variant)))
        .then((hit) => {
          if (active) found(hit ? variant : undefined);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [variant]);
  const busy = !!progress;
  function cancel() {
    task.current?.abort();
    task.current = null;
    tick(undefined);
  }
  function reset() {
    check(undefined);
    fail(undefined);
    stored(undefined);
    keep(undefined);
  }
  function draftFor(basis: Draft, result: Result): Draft {
    const position = { x: 0, y: 0, z: 1.6 };
    return {
      ...basis,
      scan: new Blob([result.bytes]),
      review: { surface: result.surface },
      manifest: {
        ...basis.manifest,
        spawn: position,
        transform: result.transform,
        studio: {
          ...basis.manifest.studio,
          starts: [{ ...basis.manifest.studio.starts[0], position, yaw: 90 }],
        },
      },
    };
  }
  async function startJob() {
    const v = video.current;
    if (!v || !choices?.length || !plan || task.current) return;
    const a = (task.current = new AbortController());
    const basis = blank(w("untitled"));
    let saving = Promise.resolve();
    const receive = (m: ScanMessage) => {
      if (a.signal.aborted) return;
      if (m.kind === "progress") tick(m);
      if (m.kind === "preview") {
        const d = draftFor(basis, m.result);
        keep(d);
        saving = saving
          .then(() => remember(user, d))
          .then(() => {
            if (!a.signal.aborted) stored(true);
          })
          .catch(() => {
            if (!a.signal.aborted) stored(false);
          });
      }
    };
    fail(undefined);
    tick({ kind: "progress", step: checked ? "checking" : "extracting", fraction: 0 });
    try {
      if (!checked) {
        const samples = await inspectClip(v, start, seconds, choices.at(-1)!, a.signal, receive);
        if (a.signal.aborted) return;
        if (!suggested) throw Error("coverage");
        v.currentTime = start;
        pick(suggested.quality);
        check(samples);
        return;
      }
      keep(undefined);
      stored(undefined);
      const result = await reconstruct(v, start, seconds, plan, a.signal, receive, checked, !cached);
      const d = draftFor(basis, result);
      await saving;
      if (a.signal.aborted) return;
      try {
        await remember(user, d);
      } catch {
        stored(false);
      }
      if (!a.signal.aborted) open(d);
    } catch (e) {
      if (a.signal.aborted) return;
      const code = (e as Error).message;
      if (code === "modelError") {
        found(undefined);
        fail("modelError");
        return;
      }
      if (code === "gpuError") {
        const rest = choices.filter((p) => p.quality === "quick");
        if (plan.quality !== "quick" && rest.length) {
          setChoices(rest);
          pick("quick");
          fail("retrySmall");
          if (seconds > rest[0].seconds) {
            check(undefined);
            length(rest[0].seconds);
          }
        } else {
          setChoices([]);
          fail(code);
        }
      } else fail(code === "coverage" ? "coverage" : "failed");
    } finally {
      if (task.current === a) {
        task.current = null;
        tick(undefined);
      }
    }
  }
  const current = busy ? (checked ? 3 : 1) : checked ? 2 : 1;
  return (
    <div className={"st st-video" + (file && choices?.length ? " st-loaded" : "")}>
      <div className="st-wrap">
        {(back || checked) && <button
          onClick={() => {
            cancel();
            if (checked) reset();
            else back?.();
          }}
        >
          <ArrowLeft />
          {w("back")}
        </button>}
        {!!choices?.length && (
          <small>
            {current} / 4 · {w(current === 1 ? "clip" : current === 2 ? "quality" : "generate")}
          </small>
        )}
      </div>
      {choices === undefined ? (
        <p role="status">{w("checking")}</p>
      ) : !choices.length ? (
        <>
          <p>{w("unsupported")}</p>
          {!standalone && <button className="primary" onClick={() => open(blank(w("untitled")))}>
            {w("build")}
          </button>}
        </>
      ) : (
        <>
          {!busy && !checked && (
            <>
              <div className="st-capture-guide">
                <svg viewBox="0 0 116 65" width="116" aria-hidden="true">
                  <path d="M37 9H100V37H78M58 37H37Z" stroke="currentColor" strokeWidth="3" fill="none" />
                  <path
                    d="M20 50L44 14L69 25L52 50Z M74 50L52 23L95 15L99 50Z"
                    fill="#68b88b"
                    opacity=".35"
                  />
                  <path d="M26 53H93l-6-4m6 4-6 4" stroke="#cf570f" strokeWidth="2" fill="none" />
                  <g fill="currentColor">
                    <rect x="14" y="46" width="17" height="12" rx="3" />
                    <rect x="47" y="46" width="17" height="12" rx="3" />
                  </g>
                </svg>
                <p>{w("cameraHelp")}</p>
              </div>
              <input
                type="file"
                aria-label={w("film")}
                accept="video/*"
                onChange={(e) => {
                  reset();
                  at(0);
                  setDuration(0);
                  length(0);
                  choose(e.target.files?.[0]);
                }}
              />
            </>
          )}
          {file && (
            <video
              ref={video}
              muted
              playsInline
              controls={!busy && !checked}
              hidden={!!preview}
              onLoadedMetadata={() => {
                const d = video.current!.duration;
                if (!Number.isFinite(d) || d < 1) {
                  fail("failed");
                  return;
                }
                setDuration(d);
                length(Math.min(d, max, 10));
              }}
              onError={() => fail("failed")}
            />
          )}
          {!checked && !busy && duration > 0 && (
            <>
              <div className="st-trim">
                <label>
                  {w("startTime")} · {start.toFixed(1)}
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, duration - 1)}
                    step={0.1}
                    value={start}
                    onChange={(e) => {
                      const t = Math.min(+e.target.value, duration - 1);
                      at(t);
                      length(Math.min(seconds, duration - t));
                      video.current!.currentTime = t;
                    }}
                  />
                </label>
                <label>
                  {w("duration")} · {seconds.toFixed(1)} / {Math.min(duration - start, max).toFixed(1)}
                  <input
                    type="range"
                    min={1}
                    max={Math.min(duration - start, max)}
                    step={0.1}
                    value={seconds}
                    onChange={(e) => length(Math.min(+e.target.value, max, duration - start))}
                  />
                </label>
              </div>
              <button className="primary" onClick={startJob}>
                <Film />
                {w("checkClip")}
                <ArrowRight />
              </button>
            </>
          )}
          {checked && !busy && plan && (
            <>
              <div className="st-profiles" aria-label={w("quality")} role="group">
                {available?.map((p) => (
                  <button
                    key={p.quality}
                    aria-pressed={quality === p.quality}
                    onClick={() => {
                      pick(p.quality);
                    }}
                  >
                    {w(p.quality === "detail" ? "highQuality" : p.quality)}
                    <small>
                      {w(
                        p.quality === suggested?.quality
                          ? "suggested"
                          : p.quality === "quick"
                            ? "shortWait"
                            : "longWait",
                      )}
                    </small>
                  </button>
                ))}
              </div>
              <p className="st-wrap">
                <ShieldCheck size={18} />
                {w("localVideo")}
              </p>
              {!cached && (
                <p>
                  {w("downloadHelp")}{" "}
                  <b>
                    {Math.ceil(
                      (models.revision ? models[plan.variant].bytes : models[plan.variant].sourceBytes) / 1e6,
                    )}{" "}
                    MB
                  </b>
                </p>
              )}
              <p>{w("trial")}</p>
              <button className="primary" onClick={startJob}>
                {!cached ? (
                  <>
                    <Download />
                    {w("downloadGenerate")}
                  </>
                ) : (
                  <>
                    {w("generate")}
                    <MoveRight />
                  </>
                )}
              </button>
            </>
          )}
        </>
      )}
      {preview && (
        <div className="st-review-view">
          <Preview draft={preview} />
        </div>
      )}
      {progress && (
        <div className="st-progress">
          <p role="status">
            {w(progress.step)} {progress.remaining !== undefined && <>≈ {Math.ceil(progress.remaining)} s</>}
          </p>
          <progress aria-label={w(progress.step)} value={progress.fraction} max={1} />
          <button onClick={cancel}>{w("cancel")}</button>
        </div>
      )}
      {preview && (
        <div className="st-wrap">
          <button
            onClick={() => {
              cancel();
              open(preview);
            }}
          >
            {w("usePreview")}
          </button>
          {saved !== undefined && <small>{w(saved ? "previewSaved" : "storage")}</small>}
        </div>
      )}
      {error && <p role="alert">{w(error)}</p>}
    </div>
  );
}
