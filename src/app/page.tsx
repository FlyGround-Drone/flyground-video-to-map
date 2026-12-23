"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Brand } from "@flyground/editor/components/brand";
import { LanguageMenu } from "@/components/preferences";
import { useWords } from "@flyground/editor/components/studio/words";
import { backup, drafts, remember, type Draft } from "@flyground/editor/modules/studio/document";
const Video = dynamic(() => import("@/components/studio/video"), { ssr: false });
const Review = dynamic(() => import("@/components/studio/scan-review"), { ssr: false });

export default function Home() {
  const w = useWords(), [current, show] = useState<Draft>(), [rows, list] = useState<Draft[]>([]);
  const [error, fail] = useState(false);
  function exit() { show(undefined); }
  useEffect(() => {
    let active = true;
    if (!current) drafts("local").then(items => { if (active) list(items); }).catch(() => fail(true));
    return () => { active = false; };
  }, [current]);
  if (current) return <Review key={current.id} user="local" limited={false} initial={current} exit={exit}
    open={backup} />;
  return <div className="home-shell">
    <header className="site-header"><Brand/><LanguageMenu inline /></header>
    <main id="main" className="library-main">
      <div className="library-heading">
        <div><h1>{w("film")}<span className="orange-dot">.</span></h1><p>{w("filmHint")}</p></div>
      </div>
      <div className="st">
        <Video user="local" open={show} standalone />
        {error && <p role="alert">{w("failed")}</p>}
        {rows.length > 0 && <h2>{w("drafts")}</h2>}
        {rows.map(d => <div key={d.id} className="st-row">
          <button onClick={() => show(d)}>{d.manifest.name}</button>
          <button aria-label={w("remove")} onClick={async () => {
            if (!confirm(w("remove") + " · " + d.manifest.name + "?")) return;
            try { await remember("local", d, true); list(await drafts("local")); } catch { fail(true); }
          }}><Trash2 /></button>
        </div>)}
      </div>
    </main>
  </div>;
}
