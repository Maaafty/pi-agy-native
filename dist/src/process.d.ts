import { type ChildProcessWithoutNullStreams } from "node:child_process";
export declare function locateAgyBinary(): string | undefined;
export declare function terminateProcessTree(child: ChildProcessWithoutNullStreams, graceMs?: number): Promise<void>;
export declare function semverTuple(text: string): [number, number, number] | undefined;
export declare function versionAtLeast(actual: readonly number[], minimum: readonly number[]): boolean;
//# sourceMappingURL=process.d.ts.map