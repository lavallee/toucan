export const SCENE_KEYWORD: string
export function crc32(bytes: Uint8Array): number
export function embedSceneInPng(pngInput: Buffer | Uint8Array | ArrayBuffer, scene: unknown): Buffer
export function extractSceneFromPng(pngInput: Buffer | Uint8Array | ArrayBuffer): unknown | null
export function embedSceneInSvg(svgString: string, scene: unknown): string
export function extractSceneFromSvg(svgString: string): unknown | null
