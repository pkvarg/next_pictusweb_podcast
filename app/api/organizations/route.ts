import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/db/db'
import { isAdminSession } from '@/lib/adminGuard'
import { sameOriginOk } from '@/lib/sameOrigin'
import { resolveNotificationLimit } from '@/lib/notificationLimits'
import { softDeleteOrganization, hardDeleteOrganization } from '@/lib/organization-delete'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const isAdmin = await isAdminSession()
    const session = isAdmin ? null : await getServerSession(authOptions)
    const ownOrganizationId = session?.user?.organizationId
    if (!isAdmin && !ownOrganizationId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Admins may list everything; a signed-in client only ever gets its own organization.
    const includeDeleted = isAdmin && searchParams.get('includeDeleted') === 'true'
    const id = isAdmin ? searchParams.get('id') : ownOrganizationId

    const whereClause: any = {}

    if (id) {
      whereClause.id = id
    }

    if (!includeDeleted) {
      whereClause.deletedAt = null
    }

    const organizations = await prisma.organization.findMany({
      where: whereClause,
      include: {
        tierRelation: {
          select: {
            id: true,
            name: true,
            usersLimit: true,
            vehiclesLimit: true,
            notificationsLimit: true,
            notificationsPerVehicle: true,
            pricePerVehicle: true,
            pricePerVehicleYearly: true,
          },
        },
        parentOrganization: {
          select: {
            id: true,
            name: true,
          },
        },
        childOrganizations: {
          where: { deletedAt: null },
          select: {
            id: true,
            name: true,
            isBenefitOrg: true,
            _count: {
              select: {
                users: { where: { active: true } },
                vehicles: { where: { deletedAt: null } },
              },
            },
          },
        },
        _count: {
          select: {
            vehicles: { where: { deletedAt: null } },
            users: { where: { active: true } },
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
    })

    // Sync counts with actual values
    const orgsWithSyncedCounts = organizations.map((org) => {
      const actualOwnVehicleCount = org._count.vehicles
      const actualOwnUserCount = org._count.users

      // For parent orgs, aggregate counts from benefit sub-orgs
      const benefitChildren = org.childOrganizations.filter((child) => (child as any).isBenefitOrg)
      const benefitUsersCount = benefitChildren.reduce(
        (sum, child) => sum + (child as any)._count.users,
        0,
      )
      const benefitVehiclesCount = benefitChildren.reduce(
        (sum, child) => sum + (child as any)._count.vehicles,
        0,
      )
      const totalUserCount = actualOwnUserCount + benefitUsersCount
      const totalVehicleCount = actualOwnVehicleCount + benefitVehiclesCount

      // Fire-and-forget sync stored counters
      if (
        org.currentVehiclesCount !== totalVehicleCount ||
        org.currentUsersCount !== totalUserCount
      ) {
        prisma.organization
          .update({
            where: { id: org.id },
            data: {
              currentVehiclesCount: totalVehicleCount,
              currentUsersCount: totalUserCount,
            },
          })
          .catch(() => {})
      }

      const { _count, ...orgData } = org
      // Strip internal fields from childOrganizations before returning
      const cleanChildren = org.childOrganizations.map(
        ({ _count: _, isBenefitOrg: __, ...child }) => child,
      )
      return {
        ...orgData,
        currentVehiclesCount: totalVehicleCount,
        currentUsersCount: totalUserCount,
        // Effective yearly SMS allowance (per-vehicle × vehicles for paid tiers, flat for the
        // FREE trial). Always current — scales the moment a vehicle is added.
        effectiveNotificationsLimit: resolveNotificationLimit(
          org.notificationsLimit,
          org.tierRelation?.notificationsPerVehicle ?? 0,
          totalVehicleCount,
          org.tierRelation?.notificationsLimit,
        ),
        childOrganizations: cleanChildren,
      }
    })

    return NextResponse.json({ organizations: orgsWithSyncedCounts })
  } catch (error) {
    console.error('Failed to fetch organizations:', error)
    return NextResponse.json({ error: 'Failed to fetch organizations' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  if (!sameOriginOk(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  }
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const body = await request.json()
    const {
      name,
      mainContact,
      parentOrganizationId,
      tierId,
      usersLimit,
      vehiclesLimit,
      notificationsLimit,
      purchasedVehicles,
      canCreateBenefit,
    } = body

    if (!name) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 })
    }

    const organization = await prisma.organization.create({
      data: {
        name,
        mainContact,
        parentOrganizationId: parentOrganizationId || null,
        tierId: tierId || null,
        usersLimit: usersLimit != null ? Number(usersLimit) : null,
        vehiclesLimit: vehiclesLimit != null ? Number(vehiclesLimit) : null,
        notificationsLimit: notificationsLimit != null ? Number(notificationsLimit) : null,
        purchasedVehicles: purchasedVehicles != null ? Number(purchasedVehicles) : null,
        canCreateBenefit: canCreateBenefit === true,
      },
      include: {
        tierRelation: {
          select: {
            id: true,
            name: true,
            usersLimit: true,
            vehiclesLimit: true,
            notificationsLimit: true,
            notificationsPerVehicle: true,
          },
        },
        parentOrganization: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    })

    return NextResponse.json({ organization }, { status: 201 })
  } catch (error) {
    console.error('Failed to create organization:', error)
    return NextResponse.json({ error: 'Failed to create organization' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  if (!sameOriginOk(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  }
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const body = await request.json()
    const {
      id,
      name,
      mainContact,
      parentOrganizationId,
      tierId,
      usersLimit,
      vehiclesLimit,
      notificationsLimit,
      purchasedVehicles,
      canCreateBenefit,
      freeTrialEndDate,
      freeTrialTierId,
      bonusBusinessDashboards,
      manuallyPaid,
    } = body

    if (!id) {
      return NextResponse.json({ error: 'Organization ID is required' }, { status: 400 })
    }

    // Convert empty strings / undefined to null for limit fields
    const toNullableInt = (val: any) =>
      val === '' || val === undefined || val === null ? null : Number(val)

    const organization = await prisma.organization.update({
      where: { id },
      data: {
        name,
        mainContact,
        parentOrganizationId: parentOrganizationId || null,
        tierId: tierId || null,
        usersLimit: toNullableInt(usersLimit),
        vehiclesLimit: toNullableInt(vehiclesLimit),
        notificationsLimit: toNullableInt(notificationsLimit),
        purchasedVehicles: toNullableInt(purchasedVehicles),
        ...(canCreateBenefit !== undefined && { canCreateBenefit: canCreateBenefit === true }),
        ...(freeTrialEndDate !== undefined && {
          freeTrialEndDate: freeTrialEndDate ? new Date(freeTrialEndDate) : null,
        }),
        ...(freeTrialTierId !== undefined && { freeTrialTierId: freeTrialTierId || null }),
        ...(bonusBusinessDashboards !== undefined && {
          bonusBusinessDashboards: bonusBusinessDashboards === true,
        }),
        ...(manuallyPaid !== undefined && { manuallyPaid: manuallyPaid === true }),
      },
      include: {
        parentOrganization: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    })

    return NextResponse.json({ organization })
  } catch (error) {
    console.error('Failed to update organization:', error)
    return NextResponse.json({ error: 'Failed to update organization' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  if (!sameOriginOk(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  }
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const hard = searchParams.get('hard') === 'true'

    if (!id) {
      return NextResponse.json({ error: 'Organization ID is required' }, { status: 400 })
    }

    await prisma.$transaction(async (tx) => {
      if (hard) await hardDeleteOrganization(tx, id)
      else await softDeleteOrganization(tx, id)
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Failed to delete organization:', error)
    return NextResponse.json({ error: 'Failed to delete organization' }, { status: 500 })
  }
}
