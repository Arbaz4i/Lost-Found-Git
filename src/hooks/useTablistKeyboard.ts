import React from 'react';

export function handleTablistKeyDown<T extends string>(
  e: React.KeyboardEvent<HTMLElement>,
  tabs: readonly T[],
  activeTab: T,
  onSelect: (tab: T) => void
) {
  const isRtl =
    typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  const currentIdx = tabs.indexOf(activeTab);
  if (currentIdx === -1) return;

  let nextIdx: number | null = null;
  if (e.key === 'ArrowRight') {
    nextIdx = isRtl
      ? (currentIdx - 1 + tabs.length) % tabs.length
      : (currentIdx + 1) % tabs.length;
  } else if (e.key === 'ArrowLeft') {
    nextIdx = isRtl
      ? (currentIdx + 1) % tabs.length
      : (currentIdx - 1 + tabs.length) % tabs.length;
  } else if (e.key === 'Home') {
    nextIdx = 0;
  } else if (e.key === 'End') {
    nextIdx = tabs.length - 1;
  }

  if (nextIdx === null) return;
  e.preventDefault();
  onSelect(tabs[nextIdx]);

  const tablist = e.currentTarget.closest('[role="tablist"]');
  if (tablist) {
    const buttons = tablist.querySelectorAll<HTMLElement>('[role="tab"]');
    buttons[nextIdx]?.focus();
  }
}
