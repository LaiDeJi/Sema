/**
 * One promise chain per key. Used for read-modify-write work that must not
 * interleave within the same connection, document, or profile, while unrelated
 * keys keep running concurrently. A rejected task never blocks its successor.
 */
export type KeyedQueue = <T>(key: string, task: () => Promise<T>) => Promise<T>

export function createKeyedQueue(): KeyedQueue {
  const tails = new Map<string, Promise<void>>()

  return function run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = tails.get(key) ?? Promise.resolve()
    const current = previous.then(task, task)
    const tail = current.then(
      () => undefined,
      () => undefined
    )
    tails.set(key, tail)
    return current.finally(() => {
      if (tails.get(key) === tail) tails.delete(key)
    })
  }
}
