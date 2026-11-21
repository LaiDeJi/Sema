import type { JSX } from 'react'
import { EditorPane } from './editor-pane'
import { InspectorPane } from './inspector-pane'
import { TopBar } from './top-bar'

/**
 * The writing surface: its own 54px document bar above the two panes. #19/#20
 * replace the placeholder document and add the new-document entry here.
 */
export function StudioSurface(): JSX.Element {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <TopBar />
      <div className="flex min-h-0 flex-1 overflow-hidden max-[1100px]:flex-col">
        <EditorPane />
        <InspectorPane />
      </div>
    </div>
  )
}
