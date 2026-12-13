import "dotenv/config"
import { supabase } from "../server/supabase.js"
import { getDeliveryProgress } from "../server/delivery.js"

// Store initial delivery progress without inventing past courier events.
let updated = 0
let verified = 0
for (let offset = 0; ; offset += 500) {
  const { data: rows, error } = await supabase.from("orders")
    .select("id,order_status,shipping_method,admin_notes,placed_at,updated_at")
    .order("id").range(offset, offset + 499)
  if (error) throw error
  for (const order of rows) {
    const match = /^\[\[META:(.*?)\]\]\s*/s.exec(order.admin_notes || "")
    const meta = match ? JSON.parse(match[1]) : {}
    const stage = getDeliveryProgress(order, meta)
    if (meta.delivery_progress !== stage) {
      const notes = `[[META:${JSON.stringify({ ...meta, delivery_progress: stage, delivery_updated_at: order.updated_at || order.placed_at, delivery_history: meta.delivery_history || [] })}]]\n${match ? order.admin_notes.slice(match[0].length) : order.admin_notes || ""}`
      let query = supabase.from("orders").update({ admin_notes: notes }).eq("id", order.id).eq("order_status", order.order_status)
      query = order.admin_notes === null ? query.is("admin_notes", null) : query.eq("admin_notes", order.admin_notes)
      const { data: result, error: updateError } = await query.select("id,admin_notes").maybeSingle()
      if (updateError) throw updateError
      if (!result) throw new Error(`Order ${order.id} changed during initialization; rerun the script`)
      if (!result.admin_notes.includes(`"delivery_progress":"${stage}"`)) throw new Error(`Order ${order.id} was not saved`)
      updated++
    }
    const { data: saved, error: readError } = await supabase.from("orders").select("admin_notes").eq("id", order.id).single()
    if (readError) throw readError
    const savedMatch = /^\[\[META:(.*?)\]\]/s.exec(saved.admin_notes || "")
    if (!savedMatch || !JSON.parse(savedMatch[1]).delivery_progress) throw new Error(`Missing progress for ${order.id}`)
    verified++
  }
  if (rows.length < 500) break
}
console.log(JSON.stringify({ updated, verified, table: "orders", column: "admin_notes", field: "delivery_progress" }))
