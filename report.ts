export const report = (error: unknown) => console.error(error instanceof Error ? error.message : error)
