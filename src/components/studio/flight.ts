import type { ReactNode } from "react";
import type { Draft } from "@/modules/studio/document";

export type TestSession = { view: ReactNode; dispose: () => void };
export type TestFlight = (draft: Draft, limited: boolean) => Promise<TestSession>;
