import "dotenv/config"
import { supabase } from "../server/supabase.js"
import { createTransactionSync } from "../server/transaction-sync.js"

const result = await createTransactionSync(supabase).reconcile()
console.log(JSON.stringify(result))
if (result.failed) process.exitCode = 1
