export const DELIVERY_STAGES = [
  "Order Placed", "Preparing Parcel", "Ready for Pickup", "Picked Up by Courier",
  "In Transit", "Out for Delivery", "Delivered", "Collected", "Cancelled",
]

export function orderStatusForDelivery(currentStatus, stage) {
  if (["Completed", "Cancelled"].includes(currentStatus)) return currentStatus
  if (["Delivered", "Collected"].includes(stage)) return "Completed"
  if (["Picked Up by Courier", "In Transit", "Out for Delivery"].includes(stage)) return "Shipped"
  if (stage === "Preparing Parcel" && currentStatus === "Pending") return "Processing"
  return currentStatus
}

export function getDeliveryProgress(order, meta = {}) {
  const status = String(order.order_status || "").toLowerCase()
  if (status === "cancelled" || meta.cancelled) return "Cancelled"
  if (status === "completed") return order.shipping_method === "Store pickup" ? "Collected" : "Delivered"
  if (DELIVERY_STAGES.includes(meta.delivery_progress) && meta.delivery_progress !== "Cancelled") return meta.delivery_progress
  if (status === "shipped") return "In Transit"
  if (status === "processing") return "Preparing Parcel"
  return "Order Placed"
}

export function withDeliveryProgress(meta, stage, timestamp = new Date().toISOString()) {
  if (!DELIVERY_STAGES.includes(stage)) throw new Error("Invalid delivery progress")
  if (meta.delivery_progress === stage) return meta
  return {
    ...meta,
    delivery_progress: stage,
    delivery_updated_at: timestamp,
    delivery_history: [...(Array.isArray(meta.delivery_history) ? meta.delivery_history : []), { stage, timestamp }],
  }
}
