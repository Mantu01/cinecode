import { recordNote } from "../errors/degradations.js";

type NoteSink = (message: string) => void;

let activeNoteSink: NoteSink | undefined;

export function setDiagnosticNoteSink(sink: NoteSink | undefined): void {
  activeNoteSink = sink;
}

export function emitDiagnosticNote(message: string): void {
  recordNote(message);
  activeNoteSink?.(message);
}
