'use client'

import { useEffect } from 'react'

// A focused <input type="number"> steps its value on mouse-wheel / trackpad scroll, so
// scrolling the form down to the Save button silently turned "12 months" into 8 or 9.
// Dropping focus as the wheel event starts makes the browser scroll the page instead.
export default function CarCareNumberWheelGuard() {
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const el = document.activeElement
      if (el instanceof HTMLInputElement && el.type === 'number' && e.target === el) el.blur()
    }
    document.addEventListener('wheel', onWheel, { passive: true, capture: true })
    return () => document.removeEventListener('wheel', onWheel, { capture: true })
  }, [])
  return null
}
