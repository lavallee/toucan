// Lazy loader for elkjs (~2.5 MB): only fetched when a layout actually runs.
let elkPromise
export function getElk() {
	return (elkPromise ??= import('elkjs/lib/elk.bundled.js')
		.then(({ default: ELK }) => new ELK())
		.catch((err) => {
			elkPromise = null
			throw err
		}))
}
