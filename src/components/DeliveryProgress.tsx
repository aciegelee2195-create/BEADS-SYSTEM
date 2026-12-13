import type { Order } from "../types"

export function DeliveryProgress({ order }: { order: Order }) {
  const stage = order.delivery_progress || (order.order_status === "Cancelled" ? "Cancelled" : "Order Placed")
  return (
    <section className="mt-3 rounded-xl border border-[#f5bfd8] bg-[#fff5fa] p-3 text-xs text-[#6b274e]" aria-label={`Delivery progress for ${order.order_number}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Delivery Progress</strong>
        <span className="rounded-full bg-white px-3 py-1 font-bold text-[#be185d]" aria-live="polite">{stage}</span>
      </div>
      <p className="mt-2 text-[#9d5b7f]">{order.shipping_method} · Updates from the studio</p>
      {order.delivery_history?.length > 0 && (
        <ol className="mt-3 space-y-2 border-l-2 border-pink-200 pl-3">
          {order.delivery_history.map((event, index) => (
            <li key={`${event.timestamp}-${index}`} className="flex flex-wrap justify-between gap-2">
              <span className="font-semibold">{event.stage}</span>
              <time dateTime={event.timestamp} className="text-[#9d5b7f]">{new Date(event.timestamp).toLocaleString()}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
