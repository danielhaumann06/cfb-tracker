'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { PageNav } from './PageNav'
import { PullToRefresh } from './PullToRefresh'
import { TopTabs } from './TopTabs'

export function AppShell({
  children,
  showPlayoff = false,
}: {
  children: ReactNode
  // Only true while the College Football Playoff is under way.
  showPlayoff?: boolean
}) {
  const pathname = usePathname()
  const isHome = pathname === '/'

  return (
    <div
      className="flex flex-1 flex-col"
      style={
        isHome
          ? undefined
          : { paddingBottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }
      }
    >
      {!isHome && <TopTabs showPlayoff={showPlayoff} />}
      <PullToRefresh>{children}</PullToRefresh>
      {!isHome && <PageNav />}
    </div>
  )
}
