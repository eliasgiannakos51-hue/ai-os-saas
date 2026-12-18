// fast-formula-parser 1.0.19 (MIT) ships no types; the part src/lib/sheets/engine.ts uses.
declare module "fast-formula-parser" {
  type Pos = { row: number; col: number; sheet?: string };
  export default class FormulaParser {
    constructor(config: {
      onCell?: (ref: Pos) => unknown;
      onRange?: (ref: { from: Pos; to: Pos; sheet?: string }) => unknown[][];
      /** Added or replaced functions; each argument arrives as { value }. */
      functions?: Record<string, (...args: { value: unknown }[]) => unknown>;
    });
    parse(formula: string, position: { sheet: string; row: number; col: number }): unknown;
  }
}
