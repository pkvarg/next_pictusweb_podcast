import AdminLayout from '@/app/components/admin/AdminLayout'
import CarCareNotifications from '@/app/components/admin/CarCareNotifications'
import VehicleRegisterBackfill from '@/app/components/admin/VehicleRegisterBackfill'
import React from 'react'

const CarCareNotificationsAdmin = () => {
  return (
    <AdminLayout>
      <div className="space-y-8">
        <CarCareNotifications />
        <VehicleRegisterBackfill />
      </div>
    </AdminLayout>
  )
}

export default CarCareNotificationsAdmin
