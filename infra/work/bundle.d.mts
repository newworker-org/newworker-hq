// The types of bundle.mjs, for its test.
export const DEFAULT_OUT: string;
export const SERVER: string;
export const RUNNER: string;
export const PDF: string;
export function faultOf(file: string, text: string, entry?: string): string | null;
export function bundle(out?: string, entry?: string): Promise<number>;
