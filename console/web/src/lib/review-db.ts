let database: Promise<IDBDatabase> | undefined
export function openReviewDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dfs-review', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('lists')
    request.onsuccess = () => {
      const db = request.result
      db.onclose = () => {
        database = undefined
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error)
  }).catch((error) => {
    database = undefined
    throw error
  })
  return database
}
