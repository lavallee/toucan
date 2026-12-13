import * as React from 'react'
import { cn } from '@/lib/utils'
import type { MarkdownProps } from './markdown-impl'

// Streamdown + parse5 + remark/rehype are heavy and only needed when markdown content is actually shown.
const MarkdownImpl = React.lazy(() => import('./markdown-impl'))

export type { MarkdownProps }

export function Markdown(props: MarkdownProps) {
	return (
		<React.Suspense fallback={<div className={cn('text-sm leading-relaxed whitespace-pre-wrap', props.className)}>{props.children}</div>}>
			<MarkdownImpl {...props} />
		</React.Suspense>
	)
}
