'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/', label: 'Dashboard' },
  { href: '/scores', label: 'Scores' },
  { href: '/polls', label: 'Polls' },
  { href: '/conferences', label: 'Conferences' },
]

const PLAYOFF_TAB = { href: '/playoff', label: 'Playoff' }

export function TopTabs({ showPlayoff = false }: { showPlayoff?: boolean }) {
  const pathname = usePathname()
  // The Playoff tab sits right after Scores while the CFP is on.
  const tabs = showPlayoff
    ? [...TABS.slice(0, 2), PLAYOFF_TAB, ...TABS.slice(2)]
    : TABS

  return (
    <nav className="sticky top-0 z-20 flex border-b border-[var(--border-hairline)] bg-[var(--background)]">
      {tabs.map((tab) => {
        const active =
          tab.href === '/'
            ? pathname === '/'
            : pathname.startsWith(tab.href)

        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`min-w-0 flex-1 whitespace-nowrap border-b-2 py-2.5 text-center font-medium ${
              showPlayoff ? 'px-0.5 text-xs sm:px-2 sm:text-sm' : 'px-2 text-sm'
            } transition-colors ${
              active
                ? 'border-[var(--seq-fill)] text-[var(--foreground)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--foreground)]'
            }`}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
