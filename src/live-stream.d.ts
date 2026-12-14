export function subscribeLiveStream(url: string, handlers: { onOpen: () => void; onMessage: (event: MessageEvent) => void; onError: () => void }): () => void
