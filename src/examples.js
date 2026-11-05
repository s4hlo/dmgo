import { TOUR, exampleList } from './exampleList.js'

// Para adicionar um exemplo, basta soltar o .sql em src/examples/.
const files = import.meta.glob('./examples/*.sql', { query: '?raw', import: 'default', eager: true })

export const EXAMPLES = exampleList(files)
export const TOUR_SQL = EXAMPLES.find((e) => e.name === TOUR)?.sql ?? ''
