import { useState } from "react";
import type { Vec3 } from "@/modules/maps/contracts";
import { useWords, type Word } from "./words";
import type { Draft } from "@/modules/studio/drafts";
import type { Stroke } from "@/modules/studio/project";

export function Field({
  label,
  value,
  min = -2100,
  max = 2100,
  step = 0.1,
  on,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  on: (n: number) => void;
}) {
  const [raw, set] = useState<string>();
  return (
    <label>
      {label}
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={raw ?? +value.toFixed(3)}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const v = e.currentTarget.valueAsNumber;
          if (Number.isFinite(v) && v !== +value.toFixed(3))
            on(Math.min(max, Math.max(min, step === 1 ? Math.round(v) : v)));
          set(undefined);
        }}
      />
    </label>
  );
}
export function XYZ({
  value,
  label,
  on,
  min,
  max,
}: {
  value: Vec3;
  label: Word;
  on: (v: Vec3) => void;
  min?: number;
  max?: number;
}) {
  const w = useWords();
  return (
    <fieldset>
      <legend>{w(label)}</legend>
      <div className="st-row">
        {(["x", "y", "z"] as const).map((k) => (
          <Field
            key={k}
            label={k.toUpperCase()}
            value={value[k]}
            min={min}
            max={max}
            on={(n) => on({ ...value, [k]: n })}
          />
        ))}
      </div>
    </fieldset>
  );
}
const colors = {
  grass: "#719457",
  sand: "#e1c28b",
  concrete: "#bbbbad",
  stone: "#686e72",
  dirt: "#a0704c",
  snow: "#f2f5fa",
};
type Material = Stroke["material"];
export function Materials({
  d,
  value,
  on,
}: {
  d: Draft;
  value: Material;
  on: (m: Partial<Material>) => void;
}) {
  const w = useWords(),
    textures = d.assets.filter((a) => a.type === "png" || a.type === "jpeg");
  return (
    <>
      <div className="st-row st-swatches">
        {Object.entries(colors).map(([k, color]) => (
          <button
            key={k}
            title={w(k as Word)}
            aria-label={w(k as Word)}
            aria-pressed={value.color === color}
            style={{ background: color }}
            onClick={() => on({ color, texture: undefined })}
          />
        ))}
        <input
          type="color"
          aria-label={w("color")}
          value={value.color}
          onChange={(e) => on({ color: e.target.value })}
        />
      </div>
      {!!textures.length && (
        <label>
          {w("texture")}
          <select
            value={value.texture ?? ""}
            onChange={(e) => on({ texture: e.target.value || undefined, color: "#ffffff" })}
          >
            <option value="">{w("none")}</option>
            {textures.map((a, i) => (
              <option key={a.id} value={a.id}>
                {w("texture")} {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {value.texture && (
        <div className="st-row">
          <Field
            label={w("repeat")}
            min={0.1}
            max={100}
            value={value.repeat ?? 1}
            on={(repeat) => on({ repeat })}
          />
          <Field
            label={w("rotation")}
            min={-360}
            max={360}
            value={value.turn ?? 0}
            on={(turn) => on({ turn })}
          />
        </div>
      )}
    </>
  );
}
