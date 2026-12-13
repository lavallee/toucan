export const SCENE_KEYWORD: string
export function crc32(bytes: Uint8Array): number
export function embedSceneInPng(pngInput: Uint8Array | ArrayBuffer, scene: unknown): Uint8Array<ArrayBuffer>
export function extractSceneFromPng(pngInput: Uint8Array | ArrayBuffer): unknown | null
export function embedSceneInSvg(svgString: string, scene: unknown): string
export function extractSceneFromSvg(svgString: string): unknown | null
