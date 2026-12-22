import { validateModel } from "../maps/model";
export const maxAircraftBytes = 8_000_000;
export function validateAircraftModel(bytes: ArrayBuffer) {
  const { triangles, texels } = validateModel(bytes, {
    bytes: maxAircraftBytes,
    triangles: 60_000,
    texels: 4_000_000,
  });
  return { triangles, texels };
}
