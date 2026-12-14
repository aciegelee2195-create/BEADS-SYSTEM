import { orderStatusForDelivery } from "./delivery.js"

export function orderMetadata(order) {
  const match = /^\[\[META:([\s\S]*?)\]\]/.exec(order.admin_notes || "")
  return match ? JSON.parse(match[1]) : {}
}

export function transactionFromOrder(order, items, existing = {}) {
  const meta = orderMetadata(order)
  const reason = order.cancel_reason || meta.cancel_reason || /\[\[CANCEL_REASON:(.*?)\]\]/.exec(order.admin_notes || "")?.[1] || ""
  const status = expectedOrderStatus(order)
  const subtotal = Number(order.subtotal)
  const tax = meta.vat_amount ?? (Number(order.total) - subtotal - Number(order.shipping_fee))
  const summary = items.map(item => `${item.quantity}x ${item.product_name}`).join(", ")
  return {
    invoice_no: order.order_number,
    org_name: meta.org_name || existing.org_name || "Bead Charms",
    customer_name: order.customer_name,
    product_summary: (status === "Cancelled" ? `[CANCELLED${reason ? `: ${reason}` : ""}] ${summary}` : summary).slice(0, 240),
    division: existing.division || "Beadwork",
    tx_date: new Date(order.placed_at).toISOString().slice(0, 10),
    items_count: items.reduce((sum, item) => sum + Number(item.quantity), 0),
    subtotal,
    tax_rate: Number(meta.vat_rate ?? 12),
    tax_amount: meta.vat_amount != null ? Number(meta.vat_amount) : Number(tax) > 0 ? Number(tax) : +(subtotal * 12 / 112).toFixed(2),
    amount: Number(order.total),
    payment_method: order.payment_method,
    status,
  }
}

function canonicalStatus(value) {
  return ["Pending", "Processing", "Shipped", "Completed", "Cancelled"].find(status => status.toLowerCase() === String(value).toLowerCase()) || "Pending"
}

export function expectedOrderStatus(order) {
  const meta = orderMetadata(order)
  if (meta.cancelled || meta.cancel_reason || order.cancel_reason || /\[\[CANCEL_REASON:/.test(order.admin_notes || "")) return "Cancelled"
  return orderStatusForDelivery(canonicalStatus(order.order_status), meta.delivery_progress)
}

export function transactionMatches(existing, projection) {
  return Object.entries(projection).every(([key, value]) => typeof value === "number"
    ? Number(existing[key]) === value : existing[key] === value)
}

export function createTransactionSync(db, onError = console.error) {
  const pending = new Map()
  let sweep = null

  async function syncNow(invoice) {
    let { data: order, error: orderError } = await db.from("orders").select("*").eq("order_number", invoice).maybeSingle()
    if (orderError) throw orderError
    if (!order) return { skipped: true } // Keep historical transactions if an order was removed.
    let orderRepaired = false
    const expectedStatus = expectedOrderStatus(order)
    if (canonicalStatus(order.order_status) !== expectedStatus) {
      let update = db.from("orders").update({ order_status: expectedStatus, updated_at: new Date().toISOString() })
        .eq("id", order.id).eq("order_status", order.order_status)
      update = order.admin_notes === null ? update.is("admin_notes", null) : update.eq("admin_notes", order.admin_notes)
      const { data: savedOrder, error } = await update.select("*").maybeSingle()
      if (error) throw error
      if (!savedOrder) return { skipped: true } // A newer edit will be checked next sweep.
      if (canonicalStatus(savedOrder.order_status) !== expectedStatus) throw new Error(`Order status verification failed for ${invoice}`)
      order = savedOrder
      orderRepaired = true
    }
    const { data: items, error: itemsError } = await db.from("order_items").select("*").eq("order_id", order.id).order("id")
    if (itemsError) throw itemsError
    // A checkout may still be inserting its lines. Retry it on the next sweep.
    if (!items?.length) return { skipped: true }
    const { data: existing, error: readError } = await db.from("transactions").select("*").eq("invoice_no", invoice).maybeSingle()
    if (readError) throw readError
    const projection = transactionFromOrder(order, items, existing || {})
    if (existing && transactionMatches(existing, projection)) return orderRepaired ? { updated: true } : { unchanged: true }
    const { data: saved, error } = await db.from("transactions")
      .upsert({ ...projection, updated_at: new Date().toISOString() }, { onConflict: "invoice_no" }).select("*").single()
    if (error) throw error
    if (!saved || !transactionMatches(saved, projection)) throw new Error(`Transaction verification failed for ${invoice}`)
    return { updated: true }
  }

  function syncOrder(invoice) {
    const previous = pending.get(invoice) || Promise.resolve()
    const next = previous.catch(() => {}).then(() => syncNow(invoice))
    pending.set(invoice, next)
    const cleanup = () => { if (pending.get(invoice) === next) pending.delete(invoice) }
    next.then(cleanup, cleanup)
    return next
  }

  function reconcile() {
    if (sweep) return sweep
    sweep = (async () => {
      const result = { checked: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 }
      for (let offset = 0; ; offset += 500) {
        const { data: orders, error } = await db.from("orders").select("*").order("id").range(offset, offset + 499)
        if (error) throw error
        if (!orders.length) break
        const [itemResult, txResult] = await Promise.all([
          db.from("order_items").select("*").in("order_id", orders.map(order => order.id)),
          db.from("transactions").select("*").in("invoice_no", orders.map(order => order.order_number)),
        ])
        if (itemResult.error) throw itemResult.error
        if (txResult.error) throw txResult.error
        for (const order of orders) {
          result.checked++
          try {
            const items = itemResult.data.filter(item => item.order_id === order.id).sort((a, b) => a.id - b.id)
            const existing = txResult.data.find(tx => tx.invoice_no === order.order_number)
            if (!items.length) { result.skipped++; continue }
            if (canonicalStatus(order.order_status) === expectedOrderStatus(order) && existing && transactionMatches(existing, transactionFromOrder(order, items, existing))) {
              result.unchanged++
              continue
            }
            const outcome = await syncOrder(order.order_number)
            for (const key of ["updated", "unchanged", "skipped"]) if (outcome[key]) result[key]++
          } catch (error) {
            result.failed++
            onError(`Transaction sync failed for ${order.order_number}: ${error.message}`)
          }
        }
        if (orders.length < 500) break
      }
      return result
    })().finally(() => { sweep = null })
    return sweep
  }
  return { syncOrder, reconcile }
}
