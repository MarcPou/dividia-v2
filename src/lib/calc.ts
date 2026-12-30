import type { AppState, Expense, Group } from '../data/types'

export const fmtEUR = (cents: number): string =>
  (cents / 100).toLocaleString('ca-ES', { style: 'currency', currency: 'EUR' })

export const fmtDate = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return new Date(y, m - 1, d).toLocaleDateString('ca-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

/** Part igual de cada compartidor, en cèntims, repartint el residu. */
export function sharesOf(expense: Expense): Map<string, number> {
  const result = new Map<string, number>()
  const n = expense.sharerIds.length
  if (n === 0) return result
  const base = Math.floor(expense.amountCents / n)
  let rest = expense.amountCents - base * n
  for (const id of expense.sharerIds) {
    result.set(id, base + (rest > 0 ? 1 : 0))
    if (rest > 0) rest--
  }
  return result
}

/** Saldo net de cada membre d'un grup: positiu = li deuen, negatiu = deu. */
export function groupNets(state: AppState, group: Group): Map<string, number> {
  const nets = new Map<string, number>(group.memberIds.map((id) => [id, 0]))
  const add = (id: string, cents: number) => nets.set(id, (nets.get(id) ?? 0) + cents)
  for (const e of state.expenses.filter((x) => x.groupId === group.id)) {
    add(e.payerId, e.amountCents)
    for (const [id, share] of sharesOf(e)) add(id, -share)
  }
  for (const s of state.settlements.filter((x) => x.groupId === group.id)) {
    add(s.fromId, s.amountCents)
    add(s.toId, -s.amountCents)
  }
  return nets
}

export interface Payment {
  fromId: string
  toId: string
  amountCents: number
}

/** Pagaments mínims per saldar el grup (greedy creditor/deutor). */
export function minimumPayments(nets: Map<string, number>): Payment[] {
  const debtors = [...nets.entries()]
    .filter(([, v]) => v < -0)
    .map(([id, v]) => ({ id, amount: -v }))
    .sort((a, b) => b.amount - a.amount)
  const creditors = [...nets.entries()]
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, amount: v }))
    .sort((a, b) => b.amount - a.amount)
  const payments: Payment[] = []
  let i = 0
  let j = 0
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].amount, creditors[j].amount)
    if (amount > 0) payments.push({ fromId: debtors[i].id, toId: creditors[j].id, amountCents: amount })
    debtors[i].amount -= amount
    creditors[j].amount -= amount
    if (debtors[i].amount === 0) i++
    if (creditors[j].amount === 0) j++
  }
  return payments
}

/**
 * Saldo directe entre «jo» i un amic a tots els grups:
 * positiu = l'amic em deu, negatiu = jo li dec.
 */
export function friendBalance(state: AppState, meId: string, friendId: string): number {
  let balance = 0
  for (const e of state.expenses) {
    const shares = sharesOf(e)
    if (e.payerId === meId && shares.has(friendId)) balance += shares.get(friendId)!
    if (e.payerId === friendId && shares.has(meId)) balance -= shares.get(meId)!
  }
  for (const s of state.settlements) {
    if (s.fromId === friendId && s.toId === meId) balance -= s.amountCents
    if (s.fromId === meId && s.toId === friendId) balance += s.amountCents
  }
  return balance
}

export const groupTotal = (state: AppState, groupId: string): number =>
  state.expenses.filter((e) => e.groupId === groupId).reduce((sum, e) => sum + e.amountCents, 0)
