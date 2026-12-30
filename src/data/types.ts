export interface Friend {
  id: string
  name: string
  email?: string
}

export const GROUP_TYPES = ['Viatge', 'Casa', 'Parella', 'Feina', 'Esdeveniment', 'Altres'] as const
export type GroupType = (typeof GROUP_TYPES)[number]

export interface Group {
  id: string
  name: string
  type: GroupType
  date: string // YYYY-MM-DD
  memberIds: string[]
}

/** Tipus de despesa en ordre alfabètic, amb «Altre» sempre al final. */
export const CATEGORIES = [
  'Aliments',
  'Autobús / tren',
  'Avió',
  'Combustible',
  'Cotxe',
  'Entrada activitat',
  'Hotel',
  'Pàrquing',
  'Restaurants',
  'Taxi',
  'Altre',
] as const
export type Category = (typeof CATEGORIES)[number]

export interface Expense {
  id: string
  groupId: string
  description: string
  amountCents: number
  date: string // YYYY-MM-DD
  payerId: string
  sharerIds: string[]
  category: Category
}

export interface Settlement {
  id: string
  groupId: string
  fromId: string
  toId: string
  amountCents: number
  paidAt: string // ISO
}

export interface AppState {
  friends: Friend[]
  groups: Group[]
  expenses: Expense[]
  settlements: Settlement[]
  meId: string | null
}

export const emptyState: AppState = {
  friends: [],
  groups: [],
  expenses: [],
  settlements: [],
  meId: null,
}

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)
