import { describe, it, expect, vi } from 'vitest'
import { latestVehicleMileage } from '@/lib/carcare/vehicles'

const txWith = (
  reading: { kilometers: number; date: Date } | null,
  completion: { completedMileage: number | null; completedAt: Date | null } | null,
) =>
  ({
    myVehicleMileage: { findFirst: vi.fn().mockResolvedValue(reading) },
    eventOccurrence: { findFirst: vi.fn().mockResolvedValue(completion) },
  }) as any

const day = (iso: string) => new Date(`${iso}T00:00:00Z`)

describe('latestVehicleMileage', () => {
  it('is null when the vehicle has neither a reading nor a completed event with mileage', async () => {
    expect(await latestVehicleMileage(txWith(null, null), 'v1')).toBeNull()
  })

  it('uses the recorded reading when no event was completed with mileage', async () => {
    const reading = { kilometers: 120000, date: day('2026-08-29') }

    expect(await latestVehicleMileage(txWith(reading, null), 'v1')).toEqual(reading)
  })

  it('uses the mileage entered at completion when there is no reading', async () => {
    const tx = txWith(null, { completedMileage: 85000, completedAt: day('2026-11-13') })

    expect(await latestVehicleMileage(tx, 'v1')).toEqual({
      kilometers: 85000,
      date: day('2026-11-13'),
    })
  })

  it('prefers whichever of the two is newer', async () => {
    const reading = { kilometers: 120000, date: day('2026-08-29') }
    const newer = { completedMileage: 121600, completedAt: day('2026-11-13') }
    const older = { completedMileage: 110000, completedAt: day('2026-02-07') }

    expect(await latestVehicleMileage(txWith(reading, newer), 'v1')).toEqual({
      kilometers: 121600,
      date: day('2026-11-13'),
    })
    expect(await latestVehicleMileage(txWith(reading, older), 'v1')).toEqual(reading)
  })

  it('ignores deleted readings and only looks at completed occurrences of this vehicle', async () => {
    const tx = txWith(null, null)

    await latestVehicleMileage(tx, 'v1')

    expect(tx.myVehicleMileage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { vehicleId: 'v1', deletedAt: null } }),
    )
    expect(tx.eventOccurrence.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ vehicleId: 'v1', status: 'COMPLETED' }),
      }),
    )
  })
})
