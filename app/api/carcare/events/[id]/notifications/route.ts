import { NextRequest, NextResponse } from 'next/server'
import { NotificationStage, Channel } from '@prisma/client'
import prisma from '@/db/db'
import { sameOriginOk } from '@/lib/sameOrigin'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { canModifyVehicle } from '@/lib/carcare/garage'
import { replanEvent } from '@/lib/carcare/scheduler'

const STAGES = new Set(Object.values(NotificationStage))
const CHANNELS = new Set(Object.values(Channel))

interface RuleInput {
  stage: NotificationStage
  // false = this reminder is switched off for the event (blocks the org default).
  active?: boolean
  leadDays?: number
  channels?: Channel[]
  repeatUntilActioned?: boolean
  repeatEveryDays?: number | null
}

// PUT /api/carcare/events/[id]/notifications — replace the per-event notification rules
// and the per-event recipient exclusions.
// Body: { rules?: RuleInput[], excludedRecipientIds?: string[] }
//   rules omitted — the event's rules are left as they are;
//   rules: []     — the event's own rules are removed, so it follows the org defaults again;
//   a rule with active: false switches that reminder off for this event only.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginOk(request)) return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  const { id } = await params
  const session = await resolveCarCareSession()
  if (!session?.organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = (await request.json().catch(() => ({}))) as {
    rules?: RuleInput[]
    excludedRecipientIds?: string[]
  }
  const rules = Array.isArray(body.rules)
    ? [...new Map(body.rules.filter((r) => STAGES.has(r.stage)).map((r) => [r.stage, r])).values()]
    : null

  const ok = await prisma.$transaction(async (tx) => {
    const event = await tx.recurringEvent.findFirst({
      where: { id, deletedAt: null },
      select: { vehicleId: true },
    })
    if (!event) return 'not-found'
    if (!(await canModifyVehicle(tx, session.userId, event.vehicleId))) return 'forbidden'

    if (body.excludedRecipientIds !== undefined) {
      const ids = [...new Set(body.excludedRecipientIds.filter((x) => typeof x === 'string'))]
      await tx.eventRecipientExclusion.deleteMany({ where: { recurringEventId: id } })
      for (const userId of ids) {
        await tx.eventRecipientExclusion.create({ data: { recurringEventId: id, userId } })
      }
    }

    if (rules) await tx.notificationRule.deleteMany({ where: { recurringEventId: id } })
    for (const r of rules ?? []) {
      await tx.notificationRule.create({
        data: {
          organizationId: session.organizationId!,
          recurringEventId: id,
          stage: r.stage,
          active: r.active !== false,
          leadDays: Math.max(0, Math.round(Number(r.leadDays) || 0)),
          channels: (r.channels ?? []).filter((c) => CHANNELS.has(c)),
          repeatUntilActioned: !!r.repeatUntilActioned,
          // Repeat needs a positive interval; anything under 1 (or non-numeric) means no repeat.
          repeatEveryDays:
            r.repeatUntilActioned && Number(r.repeatEveryDays) >= 1
              ? Math.round(Number(r.repeatEveryDays))
              : null,
        },
      })
    }

    // Apply the change to reminders that are already planned.
    await replanEvent(tx, id)

    return 'ok'
  })

  if (ok === 'ok') return NextResponse.json({ ok: true })
  return NextResponse.json({ error: ok }, { status: ok === 'not-found' ? 404 : 403 })
}
