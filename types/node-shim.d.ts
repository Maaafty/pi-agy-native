declare const process: any;
declare const Buffer: {
  byteLength(input: string, encoding?: string): number;
  from(input: any, encoding?: string): any;
};
type Buffer = any;
declare class DOMException extends Error { constructor(message?: string, name?: string); name: string }
declare function queueMicrotask(callback: () => void): void;
declare function setTimeout(callback: (...args: any[]) => void, ms?: number, ...args: any[]): any;
declare function clearTimeout(handle: any): void;

declare module "node:child_process" {
  export const spawn: any;
  export type ChildProcessWithoutNullStreams = any;
}
declare module "node:fs" { export const existsSync: any; }
declare module "node:os" { const os: any; export default os; }
declare module "node:path" { const path: any; export default path; }
declare module "node:string_decoder" { export class StringDecoder { constructor(encoding?: string); write(buffer: any): string; end(buffer?: any): string; } }
declare module "node:crypto" { export const createHash: any; }
declare module "node:test" { const test: any; export default test; }
declare module "node:assert/strict" { const assert: any; export default assert; }
declare module "node:fs/promises" { export const chmod: any; export const mkdtemp: any; export const writeFile: any; export const readFile: any; }
