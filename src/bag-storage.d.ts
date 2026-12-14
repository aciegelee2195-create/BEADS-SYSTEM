export const BAG_STORAGE_KEY: string
export function readSavedBag<T>(storage: Storage): T[]
export function saveBag(storage: Storage, lines: unknown[]): void
