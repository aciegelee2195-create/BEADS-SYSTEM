// A sale is counted once the order reaches its completed status.
export function isCompletedSale(order) {
  return order?.order_status === "Completed"
}
