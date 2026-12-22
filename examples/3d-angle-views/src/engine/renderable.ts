export interface Renderable {
  readonly depth: number;
  readonly draw: () => void;
  readonly kind: string;
}
