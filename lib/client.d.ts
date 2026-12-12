export const CONFIG: string

export interface ServerConfig {
	token: string
	url: string
	port?: string | number
	public?: string
	[key: string]: unknown
}

export interface ConnectOptions {
	canvas?: string
	server?: string
	agent?: string
	onActivity?: (text: string) => void
}

export interface CallOptions {
	text?: boolean
}

export interface ToucanClient {
	cfg: ServerConfig
	canvas: string | undefined
	call<T = any>(path: string, init?: RequestInit, options?: CallOptions): Promise<T>
	exec<T = any>(code: string, timeoutMs?: number, label?: string, doing?: string): Promise<T>
	say(text: string, keys?: string[]): Promise<{ tabs: number }>
	path(sub?: string): string
	url(name?: string): string
}

export function readConfig(): ServerConfig
export function connect(options?: ConnectOptions): ToucanClient
