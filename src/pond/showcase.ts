/** Whether this build has the pond for trying things out in it (`show.ts`): the app people get does not. */
export const SHOWCASE = import.meta.env.DEV || import.meta.env.MODE === 'show'
