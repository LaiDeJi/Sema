import type { JSX } from 'react'
import { TopBar } from './components/studio/top-bar'
import { EditorPane } from './components/studio/editor-pane'
import { InspectorPane } from './components/studio/inspector-pane'

export function App(): JSX.Element {
  return (
    <div className="flex h-full flex-col bg-desk text-ink">
      <TopBar />
      <main className="flex min-h-0 flex-1 max-[1100px]:flex-col">
        <EditorPane />
        <InspectorPane />
      </main>
    </div>
  )
}
